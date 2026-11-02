/**
 * Pruebas de integracion de la cola de notificaciones.
 *
 * No se llama a ningun webhook real: se sustituye global.fetch.
 * La URL usa una IP publica literal para no depender de DNS.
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
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    saveStats
} = require(
    "../../src/services/agent.service"
);

const {
    evaluateMetricAlerts
} = require(
    "../../src/services/alert.service"
);

const notificationService = require(
    "../../src/services/notification.service"
);

const channelService = require(
    "../../src/services/notification-channel.service"
);

const TRACKED_USER_IDS = [];
const TRACKED_SERVER_IDS = [];
const TRACKED_AGENT_IDS = [];

async function crearEscenario() {

    const user = await createTestUser();

    TRACKED_USER_IDS.push(user.id);

    const server = await createTestServer({
        userId: user.id
    });

    TRACKED_SERVER_IDS.push(server.id);

    const agent = await createTestAgent({
        serverId: server.id
    });

    TRACKED_AGENT_IDS.push(agent.id);

    const channel = await channelService.createChannel(
        user.id,
        {
            type: "webhook",
            name: "Hook de prueba",
            config: {
                url: "https://93.184.216.34/hook",
                format: "slack",
                secret: "s3cr3t"
            }
        }
    );

    return {
        userId: user.id,
        serverId: server.id,
        agentId: agent.id,
        channelId: channel.id
    };

}

async function encolarAlerta(agentId) {

    await saveStats(agentId, {
        cpu: 99,
        ram: 10,
        disk: 10
    });

    const resumen = await evaluateMetricAlerts();

    return notificationService.enqueueAlertEvents(resumen);

}

async function estadoOutbox(channelId) {

    const result = await getTestPool().query(
        `
        SELECT status, attempts, last_error
        FROM notification_outbox
        WHERE channel_id = $1
        ORDER BY id ASC
        `,
        [channelId]
    );

    return result.rows;

}

before(async () => {

    const info = await verifyTestConnection();

    assert.equal(info.database, "serverhub_test");

});

after(async () => {

    await cleanupTestData({
        userIds: TRACKED_USER_IDS,
        serverIds: TRACKED_SERVER_IDS,
        agentIds: TRACKED_AGENT_IDS
    });

    await closeTestPool();

});

test(
    "encola una notificación por canal y no la duplica",
    async () => {

        const { agentId, channelId } = await crearEscenario();

        const primera = await encolarAlerta(agentId);

        assert.ok(primera >= 1);

        const filas = await estadoOutbox(channelId);

        assert.equal(filas.length, 1);
        assert.equal(filas[0].status, "pending");

        const resumen = await evaluateMetricAlerts();

        const segunda = await notificationService.enqueueAlertEvents(
            resumen
        );

        assert.equal(segunda, 0);

    }
);

test(
    "envía el webhook, firma el cuerpo y marca la fila como enviada",
    async () => {

        const { agentId, channelId } = await crearEscenario();

        await encolarAlerta(agentId);

        const original = global.fetch;

        let capturado = null;

        global.fetch = async (url, options) => {

            capturado = { url, options };

            return {
                ok: true,
                status: 200,
                text: async () => ""
            };

        };

        try {

            const resultado = await notificationService.dispatchPending(100);

            assert.ok(resultado.sent >= 1);

        } finally {

            global.fetch = original;

        }

        assert.ok(capturado);
        assert.match(
            capturado.options.headers["X-ServerHub-Signature"],
            /^sha256=/
        );

        const cuerpo = JSON.parse(capturado.options.body);

        assert.match(cuerpo.text, /CPU alta/);

        const filas = await estadoOutbox(channelId);

        assert.equal(filas[0].status, "sent");
        assert.equal(filas[0].attempts, 1);

    }
);

test(
    "un webhook caído deja la fila pendiente con el error",
    async () => {

        const { agentId, channelId } = await crearEscenario();

        await encolarAlerta(agentId);

        const original = global.fetch;

        global.fetch = async () => ({
            ok: false,
            status: 500,
            text: async () => "boom"
        });

        try {

            const resultado = await notificationService.dispatchPending(100);

            assert.ok(resultado.failed >= 1);

        } finally {

            global.fetch = original;

        }

        const filas = await estadoOutbox(channelId);

        assert.equal(filas[0].status, "pending");
        assert.equal(filas[0].attempts, 1);
        assert.match(filas[0].last_error, /500/);

    }
);
