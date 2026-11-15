const pool = require("../config/db");

const {
    createAuditLog
} = require("./audit.service");

const {
    assertSafeWebhookUrl
} = require("../utils/webhook-url");

const notificationService = require("./notification.service");

const emailNotifier = require("./notifiers/email.notifier");

/**
 * CRUD de canales de notificacion.
 *
 * Los secretos (secreto del webhook y token de Telegram) se
 * guardan porque hacen falta para firmar o llamar a la API, pero
 * nunca se devuelven completos: la API los enmascara.
 */

const SECRET_MASK = "••••••";

function channelNotFound() {

    const error = new Error("Canal no encontrado");
    error.statusCode = 404;
    return error;

}

function invalidConfig(message) {

    const error = new Error(message);
    error.statusCode = 400;
    return error;

}

function sanitizeChannel(channel) {

    const config = { ...(channel.config || {}) };

    if (channel.type === "webhook" && config.secret) {

        config.secret = SECRET_MASK;

    }

    if (channel.type === "telegram") {

        config.botTokenSet = Boolean(config.botToken);
        delete config.botToken;

    }

    return {
        ...channel,
        config
    };

}

/**
 * Conserva el secreto anterior si el cliente no manda uno nuevo.
 * El formulario recibe la mascara y no debe sobrescribir con ella.
 */
function secretOrPrevious(incoming, previous) {

    if (
        typeof incoming === "string" &&
        incoming !== "" &&
        incoming !== SECRET_MASK
    ) {

        return incoming;

    }

    return previous;

}

function normalizeConfig(type, config = {}, previous = {}) {

    if (type === "email") {

        const address = String(
            config.address ?? previous.address ?? ""
        ).trim();

        if (!address) {

            throw invalidConfig(
                "El canal de email necesita una dirección"
            );

        }

        return { address };

    }

    if (type === "webhook") {

        const url = String(
            config.url ?? previous.url ?? ""
        ).trim();

        if (!url) {

            throw invalidConfig(
                "El canal de webhook necesita una URL"
            );

        }

        const format = ["generic", "slack", "discord"].includes(
            config.format ?? previous.format
        )
            ? config.format ?? previous.format
            : "generic";

        const secret = secretOrPrevious(
            config.secret,
            previous.secret
        );

        return secret
            ? { url, format, secret }
            : { url, format };

    }

    if (type === "telegram") {

        const botToken = secretOrPrevious(
            config.botToken,
            previous.botToken
        );

        const chatId = String(
            config.chatId ?? previous.chatId ?? ""
        ).trim();

        if (!botToken) {

            throw invalidConfig(
                "El canal de Telegram necesita un bot token"
            );

        }

        if (!chatId) {

            throw invalidConfig(
                "El canal de Telegram necesita un chat_id"
            );

        }

        return { botToken, chatId };

    }

    throw invalidConfig("Tipo de canal no soportado");

}

async function listChannels(userId) {

    const result = await pool.query(
        `
        SELECT
            id,
            user_id,
            type,
            name,
            config,
            enabled,
            created_at,
            updated_at
        FROM notification_channels
        WHERE user_id = $1
        ORDER BY id ASC
        `,
        [userId]
    );

    return result.rows.map(sanitizeChannel);

}

async function getRawChannel(userId, channelId) {

    const result = await pool.query(
        `
        SELECT *
        FROM notification_channels
        WHERE id = $1
        AND user_id = $2
        `,
        [channelId, userId]
    );

    return result.rows[0] || null;

}

async function createChannel(userId, data) {

    const config = normalizeConfig(data.type, data.config);

    if (data.type === "webhook") {

        await assertSafeWebhookUrl(config.url);

    }

    const result = await pool.query(
        `
        INSERT INTO notification_channels
        (
            user_id,
            type,
            name,
            config,
            enabled
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        `,
        [
            userId,
            data.type,
            data.name,
            config,
            data.enabled !== false
        ]
    );

    const channel = result.rows[0];

    await createAuditLog(
        "NOTIFICATION_CHANNEL_CREATED",
        {
            channelId: channel.id,
            userId,
            type: channel.type,
            name: channel.name
        }
    );

    return sanitizeChannel(channel);

}

async function updateChannel(userId, channelId, data) {

    const previous = await getRawChannel(userId, channelId);

    if (!previous) {

        throw channelNotFound();

    }

    const type = data.type || previous.type;

    const config = normalizeConfig(
        type,
        data.config || {},
        previous.config || {}
    );

    if (type === "webhook") {

        await assertSafeWebhookUrl(config.url);

    }

    const result = await pool.query(
        `
        UPDATE notification_channels
        SET
            type = $3,
            name = $4,
            config = $5,
            enabled = $6,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        AND user_id = $2
        RETURNING *
        `,
        [
            channelId,
            userId,
            type,
            data.name || previous.name,
            config,
            data.enabled === undefined
                ? previous.enabled
                : data.enabled
        ]
    );

    const channel = result.rows[0];

    await createAuditLog(
        "NOTIFICATION_CHANNEL_UPDATED",
        {
            channelId: channel.id,
            userId,
            type: channel.type,
            name: channel.name
        }
    );

    return sanitizeChannel(channel);

}

async function deleteChannel(userId, channelId) {

    const result = await pool.query(
        `
        DELETE FROM notification_channels
        WHERE id = $1
        AND user_id = $2
        RETURNING id, type, name
        `,
        [channelId, userId]
    );

    const channel = result.rows[0];

    if (!channel) {

        throw channelNotFound();

    }

    await createAuditLog(
        "NOTIFICATION_CHANNEL_DELETED",
        {
            channelId: channel.id,
            userId,
            type: channel.type,
            name: channel.name
        }
    );

    return channel;

}

async function testChannel(userId, channelId) {

    const channel = await getRawChannel(userId, channelId);

    if (!channel) {

        throw channelNotFound();

    }

    if (
        channel.type === "email" &&
        !emailNotifier.isEmailConfigured()
    ) {

        const error = new Error(
            "SMTP no configurado: define SMTP_HOST para enviar correos"
        );

        error.statusCode = 503;
        throw error;

    }

    await notificationService.sendTest(channel);

    return {
        type: channel.type,
        name: channel.name
    };

}

function getCapabilities() {

    return {
        email: emailNotifier.isEmailConfigured(),
        webhook: true,
        telegram: true
    };

}

module.exports = {
    SECRET_MASK,
    listChannels,
    createChannel,
    updateChannel,
    deleteChannel,
    testChannel,
    getCapabilities,
    normalizeConfig,
    sanitizeChannel
};
