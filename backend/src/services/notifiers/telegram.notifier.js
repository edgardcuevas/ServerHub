const env = require("../../config/env");
const {
    buildTelegramPayload
} = require("../notification-format");

/**
 * Envio por Telegram.
 *
 * La URL base la fija el backend, no el usuario: el canal solo
 * aporta token y chat_id. Eso evita que Telegram sea otra via
 * de SSRF.
 */
async function send(channel, alert, event) {

    const config = channel.config || {};

    if (!config.botToken || !config.chatId) {

        throw new Error(
            "El canal de Telegram no tiene token o chat_id"
        );

    }

    const url =
        `${String(env.TELEGRAM_API_BASE).replace(/\/+$/, "")}/bot${config.botToken}/sendMessage`;

    const controller = new AbortController();

    const timeout = setTimeout(
        () => controller.abort(),
        env.WEBHOOK_TIMEOUT_MS
    );

    let response;

    try {

        response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(
                buildTelegramPayload(config.chatId, alert, event)
            ),
            signal: controller.signal
        });

    } catch (error) {

        if (error.name === "AbortError") {

            throw new Error(
                `Telegram no respondió en ${env.WEBHOOK_TIMEOUT_MS} ms`
            );

        }

        throw new Error(
            `No se pudo conectar con Telegram: ${error.message}`
        );

    } finally {

        clearTimeout(timeout);

    }

    const data = await response
        .json()
        .catch(() => null);

    if (!response.ok || data?.ok === false) {

        throw new Error(
            `Telegram respondió ${response.status}: ${data?.description || "sin detalle"}`
        );

    }

}

module.exports = {
    send
};
