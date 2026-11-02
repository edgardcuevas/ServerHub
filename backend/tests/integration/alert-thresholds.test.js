/**
 * Pruebas de integracion de los umbrales por servidor y de la
 * supresion de alertas durante una ventana de mantenimiento.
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
    evaluateMetricAlerts,
    checkOfflineAgents
} = require(
    "../../src/services/alert.service"
);

const TRACKED_USER_IDS = [];
const TRACKED_SERVER_IDS = [];
const TRACKED_AGENT_IDS = [];

async function crearAgente() {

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

    return {
        userId: user.id,
        serverId: server.id,
        agentId: agent.id
    };

}

async function alertas(serverId, type) {

    const result = await getTestPool().query(
        `
        SELECT id, is_resolved, resolved_at, message
        FROM alerts
        WHERE server_id = $1
        AND type = $2
        ORDER BY id ASC
        `,
        [serverId, type]
    );

    return result.rows;

}

async function crearVentana(serverId) {

    await getTestPool().query(
        `
        INSERT INTO maintenance_windows
        (
            server_id,
            starts_at,
            ends_at,
            reason
        )
        VALUES (
            $1,
            CURRENT_TIMESTAMP - interval '1 hour',
            CURRENT_TIMESTAMP + interval '1 hour',
            'prueba'
        )
        `,
        [serverId]
    );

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
    "una métrica por encima del umbral del servidor crea la alerta",
    async () => {

        const { serverId, agentId } = await crearAgente();

        await getTestPool().query(
            `
            UPDATE servers
            SET cpu_threshold = 80,
                ram_threshold = 99,
                disk_threshold = 99
            WHERE id = $1
            `,
            [serverId]
        );

        await saveStats(agentId, {
            cpu: 85,
            ram: 10,
            disk: 10
        });

        const resumen = await evaluateMetricAlerts();

        assert.ok(resumen.created >= 1);

        const cpu = await alertas(serverId, "CPU_HIGH");

        assert.equal(cpu.length, 1);
        assert.equal(cpu[0].message, "CPU al 85%");
        assert.equal(cpu[0].is_resolved, false);

    }
);

test(
    "una métrica por debajo del umbral resuelve la alerta",
    async () => {

        const { serverId, agentId } = await crearAgente();

        await getTestPool().query(
            `
            UPDATE servers
            SET cpu_threshold = 80,
                ram_threshold = 99,
                disk_threshold = 99
            WHERE id = $1
            `,
            [serverId]
        );

        await saveStats(agentId, {
            cpu: 85,
            ram: 10,
            disk: 10
        });

        await evaluateMetricAlerts();

        await saveStats(agentId, {
            cpu: 70,
            ram: 10,
            disk: 10
        });

        await evaluateMetricAlerts();

        const cpu = await alertas(serverId, "CPU_HIGH");

        assert.equal(cpu.length, 1);
        assert.equal(cpu[0].is_resolved, true);
        assert.ok(cpu[0].resolved_at);

    }
);

test(
    "una ventana activa impide crear alertas de métricas",
    async () => {

        const { serverId, agentId } = await crearAgente();

        await crearVentana(serverId);

        await saveStats(agentId, {
            cpu: 99,
            ram: 99,
            disk: 99
        });

        await evaluateMetricAlerts();

        assert.equal(
            (await alertas(serverId, "CPU_HIGH")).length,
            0
        );

    }
);

test(
    "al terminar la ventana la métrica vuelve a alertar",
    async () => {

        const { serverId, agentId } = await crearAgente();

        await crearVentana(serverId);

        await saveStats(agentId, {
            cpu: 99,
            ram: 10,
            disk: 10
        });

        await evaluateMetricAlerts();

        assert.equal(
            (await alertas(serverId, "CPU_HIGH")).length,
            0
        );

        await getTestPool().query(
            `
            DELETE FROM maintenance_windows
            WHERE server_id = $1
            `,
            [serverId]
        );

        await evaluateMetricAlerts();

        assert.equal(
            (await alertas(serverId, "CPU_HIGH")).length,
            1
        );

    }
);

test(
    "una ventana activa impide la alerta de agente offline",
    async () => {

        const { serverId, agentId } = await crearAgente();

        await getTestPool().query(
            `
            UPDATE agents
            SET last_seen =
                CURRENT_TIMESTAMP - interval '10 minutes'
            WHERE id = $1
            `,
            [agentId]
        );

        await crearVentana(serverId);

        await checkOfflineAgents();

        assert.equal(
            (await alertas(serverId, "AGENT_OFFLINE")).length,
            0
        );

    }
);
