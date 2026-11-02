const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    buildAlertText,
    buildGenericPayload,
    buildWebhookPayload,
    buildTelegramPayload,
    escapeHtml
} = require(
    "../../../src/services/notification-format"
);

const ALERTA = {
    id: 7,
    server_id: 3,
    server_name: "web-01",
    type: "CPU_HIGH",
    message: "CPU al 95% (umbral 90%)",
    created_at: "2026-10-24T10:00:00.000Z",
    is_resolved: false
};

test(
    "el texto de una alerta creada incluye servidor y mensaje",
    () => {

        const texto = buildAlertText(ALERTA, "created");

        assert.match(texto, /CPU alta/);
        assert.match(texto, /web-01/);
        assert.match(texto, /95%/);

    }
);

test(
    "el texto de una alerta resuelta usa el icono de resuelta",
    () => {

        const texto = buildAlertText(ALERTA, "resolved");

        assert.match(texto, /Resuelta/);
        assert.match(texto, /CPU alta/);

    }
);

test(
    "la prueba usa un texto fijo y no depende de la alerta",
    () => {

        assert.equal(
            buildAlertText(ALERTA, "test"),
            "🧪 Notificación de prueba de ServerHub"
        );

    }
);

test(
    "un tipo desconocido se muestra tal cual",
    () => {

        const texto = buildAlertText(
            { ...ALERTA, type: "OTRO" },
            "created"
        );

        assert.match(texto, /OTRO/);

    }
);

test(
    "el payload generico incluye evento, alerta y servidor",
    () => {

        const payload = buildGenericPayload(ALERTA, "created");

        assert.equal(payload.event, "created");
        assert.equal(payload.alert.id, 7);
        assert.equal(payload.alert.type, "CPU_HIGH");
        assert.equal(payload.server.name, "web-01");
        assert.ok(payload.sent_at);

    }
);

test(
    "Slack recibe text y Discord recibe content",
    () => {

        assert.deepEqual(
            Object.keys(buildWebhookPayload("slack", ALERTA, "created")),
            ["text"]
        );

        assert.deepEqual(
            Object.keys(buildWebhookPayload("discord", ALERTA, "created")),
            ["content"]
        );

    }
);

test(
    "un formato desconocido cae en el payload generico",
    () => {

        const payload = buildWebhookPayload("otro", ALERTA, "created");

        assert.equal(payload.event, "created");
        assert.ok(payload.alert);

    }
);

test(
    "escapa HTML para no romper el parse_mode de Telegram",
    () => {

        assert.equal(
            escapeHtml("<b>CPU</b> & RAM"),
            "&lt;b&gt;CPU&lt;/b&gt; &amp; RAM"
        );

        const payload = buildTelegramPayload(
            "-100123",
            { ...ALERTA, server_name: "<web>" },
            "created"
        );

        assert.equal(payload.chat_id, "-100123");
        assert.equal(payload.parse_mode, "HTML");
        assert.doesNotMatch(payload.text, /<web>/);

    }
);
