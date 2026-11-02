const pool = require("../config/db");
const env = require("../config/env");
const logger = require("../utils/logger");

const emailNotifier = require("./notifiers/email.notifier");
const webhookNotifier = require("./notifiers/webhook.notifier");
const telegramNotifier = require("./notifiers/telegram.notifier");

/**
 * Cola de notificaciones.
 *
 * El job de alertas solo escribe en notification_outbox. Este
 * servicio se encarga del envio, los reintentos y el estado.
 * Asi un SMTP lento o un webhook caido no retrasan la
 * evaluacion de metricas.
 */

const CLAIM_MINUTES = 2;

const MAX_ERROR_LENGTH = 500;

function maxAttempts() {

    return env.NOTIFICATION_MAX_ATTEMPTS;

}

function batchSize(limit) {

    const requested = Number(limit);

    if (Number.isInteger(requested) && requested > 0) {

        return Math.min(requested, 100);

    }

    return env.NOTIFICATION_BATCH_SIZE;

}

function recortarError(message) {

    return String(message || "Error desconocido")
        .slice(0, MAX_ERROR_LENGTH);

}

/**
 * Encola un evento por cada canal habilitado del dueño del
 * servidor. El UNIQUE de la tabla evita duplicados si la misma
 * alerta se evalua dos veces.
 */
async function enqueueForEvent(alertIds, event) {

    if (!Array.isArray(alertIds) || alertIds.length === 0) {

        return 0;

    }

    const result = await pool.query(
        `
        INSERT INTO notification_outbox
        (
            channel_id,
            alert_id,
            event
        )
        SELECT
            nc.id,
            a.id,
            $2
        FROM alerts a
        INNER JOIN servers s
            ON s.id = a.server_id
        INNER JOIN notification_channels nc
            ON nc.user_id = s.user_id
            AND nc.enabled = true
        WHERE a.id = ANY($1::int[])
        ON CONFLICT (alert_id, channel_id, event)
        DO NOTHING
        `,
        [
            alertIds,
            event
        ]
    );

    return result.rowCount;

}

async function enqueueAlertEvents(resumen = {}) {

    /**
     * Los ids llegan como number si la columna es serial y como
     * string si algun dia pasa a bigint. Number() cubre ambos.
     */
    const creadas = (resumen.createdAlerts || [])
        .map((alerta) => Number(alerta.id))
        .filter((id) => Number.isInteger(id) && id > 0);

    const resueltas = (resumen.resolvedAlerts || [])
        .map((alerta) => Number(alerta.id))
        .filter((id) => Number.isInteger(id) && id > 0);

    let encoladas = 0;

    encoladas += await enqueueForEvent(creadas, "created");

    encoladas += await enqueueForEvent(resueltas, "resolved");

    return encoladas;

}

/**
 * Marca como fallidas las filas que ya agotaron sus intentos.
 * Sin esto, una fila que alcanza el maximo se queda 'pending'
 * para siempre porque la consulta de reclamo la ignora.
 */
async function markExhausted() {

    await pool.query(
        `
        UPDATE notification_outbox
        SET
            status = 'failed',
            last_error = COALESCE(
                last_error,
                'Máximo de intentos alcanzado'
            )
        WHERE status = 'pending'
        AND attempts >= $1
        AND next_attempt_at <= CURRENT_TIMESTAMP
        `,
        [maxAttempts()]
    );

}

/**
 * Reclama un lote con SKIP LOCKED y empuja next_attempt_at para
 * que otra instancia no lo tome mientras se envia. Si el proceso
 * muere a mitad, la fila se reintenta al vencer el plazo.
 */
async function claimPending(limit) {

    const result = await pool.query(
        `
        UPDATE notification_outbox AS o
        SET
            attempts = o.attempts + 1,
            next_attempt_at =
                CURRENT_TIMESTAMP +
                ($2 || ' minutes')::interval
        WHERE o.id IN (
            SELECT id
            FROM notification_outbox
            WHERE status = 'pending'
            AND attempts < $3
            AND next_attempt_at <= CURRENT_TIMESTAMP
            ORDER BY id ASC
            LIMIT $1
            FOR UPDATE SKIP LOCKED
        )
        RETURNING o.*
        `,
        [
            limit,
            String(CLAIM_MINUTES),
            maxAttempts()
        ]
    );

    return result.rows.sort((a, b) => a.id - b.id);

}

async function loadAlerts(alertIds) {

    if (alertIds.length === 0) return new Map();

    const result = await pool.query(
        `
        SELECT
            a.id,
            a.server_id,
            a.type,
            a.message,
            a.created_at,
            a.is_resolved,
            s.name AS server_name
        FROM alerts a
        INNER JOIN servers s
            ON s.id = a.server_id
        WHERE a.id = ANY($1::int[])
        `,
        [alertIds]
    );

    return new Map(
        result.rows.map((alerta) => [alerta.id, alerta])
    );

}

async function loadChannels(channelIds) {

    if (channelIds.length === 0) return new Map();

    const result = await pool.query(
        `
        SELECT *
        FROM notification_channels
        WHERE id = ANY($1::int[])
        `,
        [channelIds]
    );

    return new Map(
        result.rows.map((channel) => [channel.id, channel])
    );

}

async function sendToChannel(channel, alert, event) {

    if (channel.type === "email") {

        return emailNotifier.send(channel, alert, event);

    }

    if (channel.type === "webhook") {

        return webhookNotifier.send(channel, alert, event);

    }

    if (channel.type === "telegram") {

        return telegramNotifier.send(channel, alert, event);

    }

    throw new Error(
        `Tipo de canal no soportado: ${channel.type}`
    );

}

async function markSent(outboxId) {

    await pool.query(
        `
        UPDATE notification_outbox
        SET
            status = 'sent',
            sent_at = CURRENT_TIMESTAMP,
            last_error = NULL
        WHERE id = $1
        `,
        [outboxId]
    );

}

async function markFailed(outboxId, message, final, attempts) {

    const error = recortarError(message);

    if (final) {

        await pool.query(
            `
            UPDATE notification_outbox
            SET
                status = 'failed',
                last_error = $2
            WHERE id = $1
            `,
            [outboxId, error]
        );

        return;

    }

    /**
     * Backoff lineal: 2, 4... minutos. El reclamo ya habia
     * empujado el plazo; este UPDATE lo ajusta al intento real.
     */
    const minutos = Math.max(1, Number(attempts) * CLAIM_MINUTES);

    await pool.query(
        `
        UPDATE notification_outbox
        SET
            last_error = $2,
            next_attempt_at =
                CURRENT_TIMESTAMP +
                ($3 || ' minutes')::interval
        WHERE id = $1
        `,
        [outboxId, error, String(minutos)]
    );

}

/**
 * Envia un lote de la cola.
 *
 * @returns {Promise<{processed:number, sent:number, failed:number}>}
 */
async function dispatchPending(limit) {

    const batch = batchSize(limit);

    await markExhausted();

    const pendientes = await claimPending(batch);

    if (pendientes.length === 0) {

        return {
            processed: 0,
            sent: 0,
            failed: 0
        };

    }

    const alerts = await loadAlerts(
        [...new Set(pendientes.map((row) => row.alert_id))]
    );

    const channels = await loadChannels(
        [...new Set(pendientes.map((row) => row.channel_id))]
    );

    let sent = 0;
    let failed = 0;

    for (const row of pendientes) {

        const alert = alerts.get(row.alert_id);

        const channel = channels.get(row.channel_id);

        if (!alert || !channel) {

            await markFailed(
                row.id,
                "La alerta o el canal ya no existe",
                true,
                row.attempts
            );

            failed += 1;

            continue;

        }

        if (!channel.enabled) {

            await markFailed(
                row.id,
                "El canal está deshabilitado",
                true,
                row.attempts
            );

            failed += 1;

            continue;

        }

        try {

            await sendToChannel(channel, alert, row.event);

            await markSent(row.id);

            sent += 1;

        } catch (error) {

            const final = row.attempts >= maxAttempts();

            await markFailed(
                row.id,
                error.message,
                final,
                row.attempts
            );

            logger.warn(
                "No se pudo enviar una notificación",
                {
                    outboxId: row.id,
                    channelId: row.channel_id,
                    alertId: row.alert_id,
                    attempt: row.attempts,
                    final,
                    error: error.message
                }
            );

            failed += 1;

        }

    }

    return {
        processed: pendientes.length,
        sent,
        failed
    };

}

/**
 * Envio inmediato para el boton "Probar" de la pantalla de
 * ajustes. No pasa por la cola: el usuario espera el resultado.
 */
async function sendTest(channel) {

    const alert = {
        id: 0,
        server_id: 0,
        server_name: "Servidor de prueba",
        type: "TEST",
        message: "Notificación de prueba",
        created_at: new Date().toISOString(),
        is_resolved: false
    };

    await sendToChannel(channel, alert, "test");

}

module.exports = {
    enqueueAlertEvents,
    dispatchPending,
    sendTest,
    sendToChannel,
    maxAttempts,
    batchSize,
    CLAIM_MINUTES
};
