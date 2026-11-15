/**
 * Coherencia del estado online.
 *
 * H-01: `servers.status` se quedaba en `offline` aunque el
 * agente estuviera enviando heartbeats. El heartbeat ahora
 * marca el servidor online y la revisión periódica lo vuelve a
 * offline, en la misma consulta que ya usaba.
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
} = require(
    "../helpers/database.helper"
);

const {
    heartbeat
} = require(
    "../../src/services/agent.service"
);

const {
    checkOfflineAgents
} = require(
    "../../src/services/alert.service"
);

const {
    getServers
} = require(
    "../../src/services/server.service"
);

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

let servidor;
let agente;

async function estadoServidor() {

    const result =
        await getTestPool().query(
            `
            SELECT status
            FROM servers
            WHERE id = $1
            `,
            [servidor.id]
        );

    return result.rows[0].status;

}

async function envejecerAgente(minutos) {

    await getTestPool().query(
        `
        UPDATE agents
        SET last_seen =
            CURRENT_TIMESTAMP - ($1 || ' minutes')::interval
        WHERE id = $2
        `,
        [
            String(minutos),
            agente.id
        ]
    );

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    const usuario =
        await createTestUser();

    trackedUserIds.push(
        usuario.id
    );

    servidor =
        await createTestServer({
            userId: usuario.id
        });

    trackedServerIds.push(
        servidor.id
    );

    agente =
        await createTestAgent({
            serverId: servidor.id
        });

    trackedAgentIds.push(
        agente.id
    );

});

after(async () => {

    await cleanupTestData({
        userIds: trackedUserIds,
        serverIds: trackedServerIds,
        agentIds: trackedAgentIds
    });

    await closeTestPool();

});

test(
    "el heartbeat marca el servidor como online",
    async () => {

        await getTestPool().query(
            `
            UPDATE servers
            SET status = 'offline'
            WHERE id = $1
            `,
            [servidor.id]
        );

        await heartbeat(
            agente.agent_token
        );

        assert.equal(
            await estadoServidor(),
            "online"
        );

        const listado =
            await getServers(
                servidor.user_id,
                {
                    page: 1,
                    limit: 10
                }
            );

        const enListado =
            listado.servers.find(
                item =>
                    Number(item.id) ===
                    Number(servidor.id)
            );

        assert.equal(
            enListado.status,
            "online",
            "el listado que consume el frontend debe ver online"
        );

    }
);

test(
    "la revisión de agentes caídos marca el servidor offline",
    async () => {

        await envejecerAgente(10);

        await checkOfflineAgents();

        assert.equal(
            await estadoServidor(),
            "offline"
        );

    }
);

test(
    "la revisión vuelve a marcar online al agente recuperado",
    async () => {

        await heartbeat(
            agente.agent_token
        );

        assert.equal(
            await estadoServidor(),
            "online"
        );

        await checkOfflineAgents();

        assert.equal(
            await estadoServidor(),
            "online"
        );

    }
);
