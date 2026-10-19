const pool = require("../config/db");

async function createAlert(
    serverId,
    type,
    message
) {

    const existingAlert =
        await pool.query(
            `
            SELECT id
            FROM alerts
            WHERE server_id = $1
            AND type = $2
            AND is_resolved = false
            `,
            [
                serverId,
                type
            ]
        );

    if (
        existingAlert.rows.length > 0
    ) {
        return null;
    }

    const result =
        await pool.query(
            `
            INSERT INTO alerts
            (
                server_id,
                type,
                message
            )
            VALUES ($1, $2, $3)
            RETURNING *
            `,
            [
                serverId,
                type,
                message
            ]
        );

    return result.rows[0];
}

async function resolveAlert(
    serverId,
    type
) {

    await pool.query(
        `
        UPDATE alerts
        SET is_resolved = true
        WHERE server_id = $1
        AND type = $2
        AND is_resolved = false
        `,
        [
            serverId,
            type
        ]
    );

}

/**
 * Evaluacion de umbrales fuera del camino de las metricas.
 *
 * Antes cada muestra hacia 6-8 consultas (insert + select +
 * 3 createAlert + 3 resolveAlert). Ahora la muestra solo
 * inserta, y esta pasada revisa la ultima metrica de cada
 * agente cada 5 minutos.
 *
 * La alerta representa el ultimo valor conocido, igual que
 * antes: un agente que deja de reportar conserva su ultima
 * alerta hasta que vuelve.
 */
async function evaluateMetricAlerts() {

    const result = await pool.query(
        `
        WITH latest AS (
            SELECT DISTINCT ON (sm.agent_id)
                a.server_id,
                sm.cpu_usage,
                sm.ram_usage,
                sm.disk_usage
            FROM server_metrics sm
            INNER JOIN agents a
                ON a.id = sm.agent_id
            ORDER BY
                sm.agent_id,
                sm.created_at DESC
        ),
        muestras AS (
            SELECT
                server_id,
                'CPU_HIGH' AS type,
                cpu_usage AS value,
                'CPU al ' || cpu_usage::float8 || '%' AS message
            FROM latest
            UNION ALL
            SELECT
                server_id,
                'RAM_HIGH',
                ram_usage,
                'RAM al ' || ram_usage::float8 || '%'
            FROM latest
            UNION ALL
            SELECT
                server_id,
                'DISK_HIGH',
                disk_usage,
                'Disco al ' || disk_usage::float8 || '%'
            FROM latest
        ),
        inserted AS (
            INSERT INTO alerts
            (
                server_id,
                type,
                message
            )
            SELECT
                m.server_id,
                m.type,
                m.message
            FROM muestras m
            WHERE m.value > 90
            AND NOT EXISTS (
                SELECT 1
                FROM alerts al
                WHERE al.server_id = m.server_id
                AND al.type = m.type
                AND al.is_resolved = false
            )
            RETURNING 1
        ),
        resolved AS (
            UPDATE alerts al
            SET is_resolved = true
            WHERE al.is_resolved = false
            AND al.type IN
                ('CPU_HIGH', 'RAM_HIGH', 'DISK_HIGH')
            AND EXISTS (
                SELECT 1
                FROM muestras m
                WHERE m.server_id = al.server_id
                AND m.type = al.type
                AND m.value <= 90
            )
            RETURNING 1
        )
        SELECT
            (SELECT COUNT(*)::int FROM inserted) AS created,
            (SELECT COUNT(*)::int FROM resolved) AS resolved
        `
    );

    return result.rows[0];

}

const ALERT_LIMIT_DEFAULT = 100;

const ALERT_LIMIT_MAX = 200;

/**
 * Cursor con la forma exacta que devuelve to_char mas abajo.
 * Se valida antes de llegar al SQL y no se acepta una fecha
 * libre: un cursor invalido es una peticion mal formada (400),
 * no un error del servidor.
 */
const ALERT_CURSOR_PATTERN =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$/;

function alertPageOptions(
    options = {}
) {

    const requested =
        Number(options.limit);

    let limit =
        Number.isInteger(requested) &&
        requested > 0
            ? requested
            : ALERT_LIMIT_DEFAULT;

    if (limit > ALERT_LIMIT_MAX) {
        limit = ALERT_LIMIT_MAX;
    }

    let cursor = null;

    if (
        typeof options.cursor === "string" &&
        options.cursor.trim() !== ""
    ) {

        cursor = options.cursor.trim();

        if (
            !ALERT_CURSOR_PATTERN.test(
                cursor
            )
        ) {

            const error =
                new Error(
                    "Cursor no válido"
                );

            error.statusCode = 400;

            throw error;

        }

    }

    return {
        limit,
        cursor
    };

}

/**
 * El cursor se formatea en PostgreSQL y no en JavaScript:
 * created_at es timestamp sin zona y Date solo conserva
 * milisegundos, asi que truncar podria saltarse filas.
 *
 * Se pide limit + 1 para saber si hay pagina siguiente sin
 * hacer una segunda consulta de conteo.
 */
async function getAlertsPage(
    userId,
    options,
    onlyActive
) {

    const {
        limit,
        cursor
    } = alertPageOptions(options);

    const result = await pool.query(
        `
        SELECT
            a.*,
            to_char(
                a.created_at,
                'YYYY-MM-DD HH24:MI:SS.US'
            ) AS cursor_value
        FROM alerts a
        INNER JOIN servers s
            ON s.id = a.server_id
        WHERE s.user_id = $1
        AND ($3::timestamp IS NULL
             OR a.created_at < $3::timestamp)
        ${onlyActive
            ? "AND a.is_resolved = false"
            : ""}
        ORDER BY a.created_at DESC
        LIMIT $2
        `,
        [
            userId,
            limit + 1,
            cursor
        ]
    );

    const rows =
        result.rows;

    const alerts =
        rows
            .slice(0, limit)
            .map((row) => {

                const {
                    cursor_value,
                    ...alert
                } = row;

                return alert;

            });

    return {
        alerts,
        nextCursor:
            rows.length > limit
                ? rows[limit - 1].cursor_value
                : null,
        limit
    };

}

async function getAlerts(
    userId,
    options
) {

    return getAlertsPage(
        userId,
        options,
        false
    );

}


const OFFLINE_THRESHOLD_MINUTES = 2;

const OFFLINE_ALERT_MESSAGE =
    "El agente no reporta heartbeat";

/**
 * Una sola sentencia para todos los agentes: antes se
 * recorrian todos y se hacian 1-2 consultas por cada uno,
 * cada 5 minutos.
 *
 * Los dos CTE tocan conjuntos disjuntos de alertas, asi que
 * no necesitan verse entre si. Un agente sin last_seen se
 * ignora igual que antes: no genera ni resuelve nada.
 */
async function checkOfflineAgents() {

    const result = await pool.query(
        `
        WITH offline_agents AS (
            SELECT a.server_id
            FROM agents a
            WHERE a.last_seen IS NOT NULL
            AND a.last_seen <
                CURRENT_TIMESTAMP - ($1 || ' minutes')::interval
        ),
        inserted AS (
            INSERT INTO alerts
            (
                server_id,
                type,
                message
            )
            SELECT
                o.server_id,
                'AGENT_OFFLINE',
                $2
            FROM offline_agents o
            WHERE NOT EXISTS (
                SELECT 1
                FROM alerts al
                WHERE al.server_id = o.server_id
                AND al.type = 'AGENT_OFFLINE'
                AND al.is_resolved = false
            )
            RETURNING 1
        ),
        resolved AS (
            UPDATE alerts al
            SET is_resolved = true
            WHERE al.type = 'AGENT_OFFLINE'
            AND al.is_resolved = false
            AND EXISTS (
                SELECT 1
                FROM agents a
                WHERE a.server_id = al.server_id
                AND a.last_seen IS NOT NULL
                AND a.last_seen >=
                    CURRENT_TIMESTAMP - ($1 || ' minutes')::interval
            )
            RETURNING 1
        )
        SELECT
            (SELECT COUNT(*)::int FROM inserted) AS created,
            (SELECT COUNT(*)::int FROM resolved) AS resolved
        `,
        [
            String(OFFLINE_THRESHOLD_MINUTES),
            OFFLINE_ALERT_MESSAGE
        ]
    );

    return result.rows[0];
}

async function getActiveAlerts(
    userId,
    options
) {

    return getAlertsPage(
        userId,
        options,
        true
    );

}

module.exports = {
    createAlert,
    resolveAlert,
    getAlerts,
    checkOfflineAgents,
    evaluateMetricAlerts,
    getActiveAlerts
};
