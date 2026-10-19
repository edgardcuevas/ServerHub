/**
 * Pruebas de integracion de checkOfflineAgents.
 *
 * Fijan el comportamiento que tenia el bucle anterior:
 * avisar a los 2 minutos, no duplicar mientras siga caido y
 * resolver al volver. Ademas comprueban el motivo del cambio:
 * una sola consulta para todos los agentes, en lugar de 1-2
 * por agente y pasada.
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
    checkOfflineAgents
} = require(
    "../../src/services/alert.service"
);

const TRACKED_USER_IDS = [];
const TRACKED_SERVER_IDS = [];
const TRACKED_AGENT_IDS = [];

async function crearAgente() {

    const user =
        await createTestUser();

    TRACKED_USER_IDS.push(
        user.id
    );

    const server =
        await createTestServer({
            userId: user.id
        });

    TRACKED_SERVER_IDS.push(
        server.id
    );

    const agent =
        await createTestAgent({
            serverId: server.id
        });

    TRACKED_AGENT_IDS.push(
        agent.id
    );

    return {
        serverId: server.id,
        agentId: agent.id
    };

}

async function marcarLastSeen(
    agentId,
    minutos
) {

    await getTestPool().query(
        `
        UPDATE agents
        SET last_seen =
            CURRENT_TIMESTAMP - ($2 || ' minutes')::interval
        WHERE id = $1
        `,
        [
            agentId,
            String(minutos)
        ]
    );

}

async function alertasOffline(
    serverId
) {

    const result =
        await getTestPool().query(
            `
            SELECT id, is_resolved
            FROM alerts
            WHERE server_id = $1
            AND type = 'AGENT_OFFLINE'
            `,
            [serverId]
        );

    return result.rows;

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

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
    "crea la alerta cuando el agente lleva mas de 2 minutos caido",
    async () => {

        const { serverId, agentId } =
            await crearAgente();

        await marcarLastSeen(
            agentId,
            5
        );

        const resumen =
            await checkOfflineAgents();

        assert.ok(
            resumen.created >= 1
        );

        const alertas =
            await alertasOffline(
                serverId
            );

        assert.equal(
            alertas.length,
            1
        );

        assert.equal(
            alertas[0].is_resolved,
            false
        );

    }
);

test(
    "no duplica la alerta en la siguiente pasada",
    async () => {

        const { serverId, agentId } =
            await crearAgente();

        await marcarLastSeen(
            agentId,
            5
        );

        await checkOfflineAgents();

        const segunda =
            await checkOfflineAgents();

        assert.equal(
            segunda.created,
            0
        );

        assert.equal(
            (
                await alertasOffline(
                    serverId
                )
            ).length,
            1
        );

    }
);

test(
    "resuelve la alerta cuando el agente vuelve",
    async () => {

        const { serverId, agentId } =
            await crearAgente();

        await marcarLastSeen(
            agentId,
            5
        );

        await checkOfflineAgents();

        await marcarLastSeen(
            agentId,
            0
        );

        const resumen =
            await checkOfflineAgents();

        assert.equal(
            resumen.resolved,
            1
        );

        const alertas =
            await alertasOffline(
                serverId
            );

        assert.equal(
            alertas[0].is_resolved,
            true
        );

    }
);

test(
    "un agente que nunca reporto no altera sus alertas",
    async () => {

        const { serverId } =
            await crearAgente();

        await getTestPool().query(
            `
            INSERT INTO alerts
            (server_id, type, message)
            VALUES ($1, 'AGENT_OFFLINE', 'preexistente')
            `,
            [serverId]
        );

        await checkOfflineAgents();

        const alertas =
            await alertasOffline(
                serverId
            );

        assert.equal(
            alertas.length,
            1
        );

        assert.equal(
            alertas[0].is_resolved,
            false
        );

    }
);

test(
    "resuelve todos los agentes con una sola consulta",
    async () => {

        const agentes = [];

        for (
            let i = 0;
            i < 3;
            i++
        ) {

            const agente =
                await crearAgente();

            await marcarLastSeen(
                agente.agentId,
                5
            );

            agentes.push(
                agente
            );

        }

        const pool =
            getTestPool();

        const original =
            pool.query.bind(pool);

        let consultas = 0;

        pool.query = (...args) => {

            consultas++;

            return original(...args);

        };

        let resumen;

        try {

            resumen =
                await checkOfflineAgents();

        } finally {

            pool.query = original;

        }

        assert.equal(
            consultas,
            1,
            "checkOfflineAgents debe hacer una " +
            "sola consulta para todos los agentes"
        );

        assert.ok(
            resumen.created >= 3
        );

    }
);
