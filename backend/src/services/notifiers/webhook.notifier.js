const crypto = require("crypto");

const env = require("../../config/env");
const {
    buildWebhookPayload
} = require("../notification-format");
const {
    assertSafeWebhookUrl
} = require("../../utils/webhook-url");

const USER_AGENT = "ServerHub-Notifier/1.0";

function firma(secret, body) {

    return crypto
        .createHmac("sha256", secret)
        .update(body)
        .digest("hex");

}

/**
 * Envio a un webhook generico, Slack o Discord.
 *
 * Se revalida la URL en cada envio: entre el alta del canal y el
 * aviso, el DNS del host puede haber cambiado y apuntar ahora a
 * una direccion interna (DNS rebinding).
 */
async function send(channel, alert, event) {

    const config = channel.config || {};

    const url = await assertSafeWebhookUrl(config.url);

    const payload = buildWebhookPayload(
        config.format || "generic",
        alert,
        event
    );

    const body = JSON.stringify(payload);

    const headers = {
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "X-ServerHub-Event": event
    };

    if (config.secret) {

        headers["X-ServerHub-Signature"] =
            `sha256=${firma(config.secret, body)}`;

    }

    const controller = new AbortController();

    const timeout = setTimeout(
        () => controller.abort(),
        env.WEBHOOK_TIMEOUT_MS
    );

    let response;

    try {

        response = await fetch(url, {
            method: "POST",
            headers,
            body,
            redirect: "manual",
            signal: controller.signal
        });

    } catch (error) {

        if (error.name === "AbortError") {

            throw new Error(
                `El webhook no respondió en ${env.WEBHOOK_TIMEOUT_MS} ms`
            );

        }

        throw new Error(
            `No se pudo conectar con el webhook: ${error.message}`
        );

    } finally {

        clearTimeout(timeout);

    }

    if (!response.ok) {

        const detalle = await response
            .text()
            .catch(() => "");

        throw new Error(
            `El webhook respondió ${response.status}: ${detalle.slice(0, 200)}`
        );

    }

}

module.exports = {
    send
};
