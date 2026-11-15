/**
 * Pruebas de integracion de los canales de notificacion.
 *
 * Fijan lo que no se puede comprobar con mocks: aislamiento por
 * usuario, enmascarado de secretos y que la validacion SSRF
 * ocurre antes de escribir en la base.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const service = require(
    "../../src/services/notification-channel.service"
);

const TRACKED_USER_IDS = [];

async function crearUsuario() {

    const user = await createTestUser();

    TRACKED_USER_IDS.push(user.id);

    return user;

}

before(async () => {

    const info = await verifyTestConnection();

    assert.equal(info.database, "serverhub_test");

});

after(async () => {

    await cleanupTestData({
        userIds: TRACKED_USER_IDS
    });

    await closeTestPool();

});

test(
    "crea un webhook y guarda el secreto sin devolverlo",
    async () => {

        const user = await crearUsuario();

        const channel = await service.createChannel(
            user.id,
            {
                type: "webhook",
                name: "Hook",
                config: {
                    url: "https://93.184.216.34/hook",
                    format: "slack",
                    secret: "s3cr3t"
                }
            }
        );

        assert.equal(channel.type, "webhook");
        assert.equal(channel.config.secret, service.SECRET_MASK);

        const raw = await getTestPool().query(
            `
            SELECT config
            FROM notification_channels
            WHERE id = $1
            `,
            [channel.id]
        );

        assert.equal(raw.rows[0].config.secret, "s3cr3t");

    }
);

test(
    "una edición parcial conserva el secreto y el resto del config",
    async () => {

        const user = await crearUsuario();

        const channel = await service.createChannel(
            user.id,
            {
                type: "webhook",
                name: "Hook",
                config: {
                    url: "https://93.184.216.34/hook",
                    format: "discord",
                    secret: "s3cr3t"
                }
            }
        );

        const updated = await service.updateChannel(
            user.id,
            channel.id,
            { name: "Hook renombrado" }
        );

        assert.equal(updated.name, "Hook renombrado");
        assert.equal(updated.config.format, "discord");
        assert.equal(updated.config.secret, service.SECRET_MASK);

        const raw = await getTestPool().query(
            `
            SELECT config
            FROM notification_channels
            WHERE id = $1
            `,
            [channel.id]
        );

        assert.equal(raw.rows[0].config.secret, "s3cr3t");

    }
);

test(
    "deshabilitar un canal no borra su configuración",
    async () => {

        const user = await crearUsuario();

        const channel = await service.createChannel(
            user.id,
            {
                type: "email",
                name: "Correo",
                config: { address: "ops@empresa.com" }
            }
        );

        const updated = await service.updateChannel(
            user.id,
            channel.id,
            { enabled: false }
        );

        assert.equal(updated.enabled, false);
        assert.equal(updated.config.address, "ops@empresa.com");

    }
);

test(
    "cada usuario solo ve sus propios canales",
    async () => {

        const propietario = await crearUsuario();
        const otro = await crearUsuario();

        await service.createChannel(
            propietario.id,
            {
                type: "email",
                name: "Privado",
                config: { address: "privado@empresa.com" }
            }
        );

        const canales = await service.listChannels(otro.id);

        assert.equal(canales.length, 0);

    }
);

test(
    "no se puede borrar un canal de otro usuario",
    async () => {

        const propietario = await crearUsuario();
        const otro = await crearUsuario();

        const channel = await service.createChannel(
            propietario.id,
            {
                type: "email",
                name: "Privado",
                config: { address: "privado@empresa.com" }
            }
        );

        await assert.rejects(
            () => service.deleteChannel(otro.id, channel.id),
            /no encontrado/i
        );

    }
);

test(
    "el token de Telegram se guarda pero no se devuelve",
    async () => {

        const user = await crearUsuario();

        const channel = await service.createChannel(
            user.id,
            {
                type: "telegram",
                name: "Telegram",
                config: {
                    botToken: "123456789:AAH-abcdefghijklmnopqrstuvwxyz",
                    chatId: "-100123456"
                }
            }
        );

        assert.equal(channel.config.botToken, undefined);
        assert.equal(channel.config.botTokenSet, true);
        assert.equal(channel.config.chatId, "-100123456");

    }
);

test(
    "rechaza un webhook que apunta a una dirección privada",
    async () => {

        const user = await crearUsuario();

        await assert.rejects(
            () => service.createChannel(
                user.id,
                {
                    type: "webhook",
                    name: "Local",
                    config: { url: "http://127.0.0.1/hook" }
                }
            ),
            /privada/
        );

        const canales = await service.listChannels(user.id);

        assert.equal(canales.length, 0);

    }
);

test(
    "probar un canal email sin SMTP responde 503",
    async () => {

        const user = await crearUsuario();

        const channel = await service.createChannel(
            user.id,
            {
                type: "email",
                name: "Correo",
                config: {
                    address: "alertas@example.com"
                }
            }
        );

        await assert.rejects(
            () => service.testChannel(
                user.id,
                channel.id
            ),
            (error) =>
                error.statusCode === 503 &&
                /SMTP no configurado/.test(
                    error.message
                )
        );

    }
);
