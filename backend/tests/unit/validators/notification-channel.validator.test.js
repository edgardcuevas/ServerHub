const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    createSchema,
    updateSchema
} = require(
    "../../../src/validators/notification-channel.validator"
);

test(
    "acepta un canal de email válido",
    () => {

        const { error, value } = createSchema.validate({
            type: "email",
            name: "Guardia",
            config: { address: "ops@empresa.com" }
        });

        assert.equal(error, undefined);
        assert.equal(value.enabled, true);

    }
);

test(
    "acepta un webhook con formato por defecto",
    () => {

        const { error, value } = createSchema.validate({
            type: "webhook",
            name: "Slack",
            config: { url: "https://hooks.slack.com/services/abc" }
        });

        assert.equal(error, undefined);
        assert.equal(value.config.format, "generic");

    }
);

test(
    "acepta un canal de Telegram válido",
    () => {

        const { error } = createSchema.validate({
            type: "telegram",
            name: "Telegram",
            config: {
                botToken: "123456789:AAH-abcdefghijklmnopqrstuvwxyz",
                chatId: "-100123456"
            }
        });

        assert.equal(error, undefined);

    }
);

test(
    "rechaza un webhook sin URL",
    () => {

        const { error } = createSchema.validate({
            type: "webhook",
            name: "Slack",
            config: { format: "slack" }
        });

        assert.ok(error);

    }
);

test(
    "rechaza un email inválido",
    () => {

        const { error } = createSchema.validate({
            type: "email",
            name: "Guardia",
            config: { address: "no-es-un-correo" }
        });

        assert.ok(error);

    }
);

test(
    "rechaza un bot token de Telegram mal formado",
    () => {

        const { error } = createSchema.validate({
            type: "telegram",
            name: "Telegram",
            config: { botToken: "abc", chatId: "-100123" }
        });

        assert.ok(error);

    }
);

test(
    "rechaza un tipo desconocido",
    () => {

        const { error } = createSchema.validate({
            type: "sms",
            name: "SMS",
            config: {}
        });

        assert.ok(error);

    }
);

test(
    "la edición acepta campos parciales",
    () => {

        const { error } = updateSchema.validate({
            name: "Nuevo nombre"
        });

        assert.equal(error, undefined);

    }
);

test(
    "la edición rechaza un cuerpo vacío",
    () => {

        const { error } = updateSchema.validate({});

        assert.ok(error);

    }
);

test(
    "la edicion conserva las claves de config al limpiar desconocidas",
    () => {

        const { error, value } = updateSchema.validate(
            {
                config: {
                    url: "https://93.184.216.34/hook"
                }
            },
            { stripUnknown: true }
        );

        assert.equal(error, undefined);
        assert.equal(
            value.config.url,
            "https://93.184.216.34/hook"
        );

    }
);
