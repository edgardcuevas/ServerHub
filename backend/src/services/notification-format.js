/**
 * Formato de los avisos de alerta.
 *
 * Vive aparte del servicio para poder probarlo sin base de datos
 * ni red. Los notificadores solo eligen el sobre (email, JSON,
 * Telegram) y este modulo decide el texto comun.
 */

const ALERT_LABELS = {
    CPU_HIGH: "CPU alta",
    RAM_HIGH: "RAM alta",
    DISK_HIGH: "Disco alto",
    AGENT_OFFLINE: "Agente sin conexión"
};

const EVENT_LABELS = {
    created: "Alerta",
    resolved: "Resuelta",
    test: "Prueba"
};

function alertLabel(type) {

    return ALERT_LABELS[type] || type;

}

function buildAlertText(alert, event = "created") {

    if (event === "test") {

        return "🧪 Notificación de prueba de ServerHub";

    }

    const icon = event === "resolved" ? "✅" : "🔴";

    const estado = EVENT_LABELS[event] || EVENT_LABELS.created;

    const servidor = alert.server_name || `servidor ${alert.server_id}`;

    return `${icon} ${estado}: ${alertLabel(alert.type)} en ${servidor} — ${alert.message}`;

}

function escapeHtml(value) {

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

}

/**
 * Cuerpo del webhook generico. Incluye el texto ya formateado
 * para que un receptor simple no tenga que reconstruirlo.
 */
function buildGenericPayload(alert, event) {

    return {
        event,
        text: buildAlertText(alert, event),
        alert: {
            id: alert.id,
            type: alert.type,
            message: alert.message,
            created_at: alert.created_at,
            is_resolved: alert.is_resolved
        },
        server: {
            id: alert.server_id,
            name: alert.server_name || null
        },
        sent_at: new Date().toISOString()
    };

}

function buildWebhookPayload(format, alert, event) {

    const text = buildAlertText(alert, event);

    if (format === "slack") {

        return { text };

    }

    if (format === "discord") {

        return { content: text };

    }

    return buildGenericPayload(alert, event);

}

function buildTelegramPayload(chatId, alert, event) {

    return {
        chat_id: chatId,
        text: escapeHtml(buildAlertText(alert, event)),
        parse_mode: "HTML"
    };

}

module.exports = {
    ALERT_LABELS,
    EVENT_LABELS,
    alertLabel,
    buildAlertText,
    buildGenericPayload,
    buildWebhookPayload,
    buildTelegramPayload,
    escapeHtml
};
