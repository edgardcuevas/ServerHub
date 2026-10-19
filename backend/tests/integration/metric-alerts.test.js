/**
 * Pruebas de integracion de saveStats y evaluateMetricAlerts.
 *
 * Regresion: saveStats hacia 6-8 consultas por muestra y
 * generaba las alertas en el camino critico. Ahora inserta en
 * una sola sentencia y la evaluacion de umbrales ocurre en un
 * job cada 5 minutos. Lo que se fija aqui:
 *
 * 1. Guardar una muestra cuesta exactamente una consulta.
 * 2. Una muestra alta sigue generando su alerta.
 * 3. No se duplica en la siguiente pasada.
 * 4. Bajar del umbral la resuelve.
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

async function alertas(
    serverId,
    type
) {

    const result =
        await getTestPool().query(
            `
            SELECT id, is_resolved, message
            FROM alerts
            WHERE server_id = $1
            AND type = $2
            `,
            [
                serverId,
                type
            ]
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
    "saveStats guarda la muestra con una sola consulta",
    async () => {

        const { agentId } =
            await crearAgente();

        const pool =
            getTestPool();

        const original =
            pool.query.bind(pool);

        let consultas = 0;

        pool.query = (...args) => {

            consultas++;

            return original(...args);

        };

        let metrica;

        try {

            metrica =
                await saveStats(
                    agentId,
                    {
                        cpu: 20,
                        ram: 30,
                        disk: 40
                    }
                );

        } finally {

            pool.query = original;

        }

        assert.equal(
            consultas,
            1
        );

        assert.equal(
            Number(metrica.cpu_usage),
            20
        );

        assert.equal(
            Number(metrica.ram_usage),
            30
        );

        assert.equal(
            Number(metrica.disk_usage),
            40
        );

    }
);

test(
    "saveStats rechaza un agente inexistente",
    async () => {

        await assert.rejects(
            saveStats(
                2147483647,
                {
                    cpu: 10,
                    ram: 10,
                    disk: 10
                }
            ),
            /Agente no encontrado/
        );

    }
);

test(
    "una metrica alta sigue generando alerta desde el job",
    async () => {

        const { serverId, agentId } =
            await crearAgente();

        await saveStats(
            agentId,
            {
                cpu: 95,
                ram: 10,
                disk: 10
            }
        );

        assert.equal(
            (
                await alertas(
                    serverId,
                    "CPU_HIGH"
                )
            ).length,
            0,
            "saveStats ya no crea alertas"
        );

        await evaluateMetricAlerts();

        const creadas =
            await alertas(
                serverId,
                "CPU_HIGH"
            );

        assert.equal(
            creadas.length,
            1
        );

        assert.equal(
            creadas[0].is_resolved,
            false
        );

        assert.equal(
            creadas[0].message,
            "CPU al 95%"
        );

    }
);

test(
    "la siguiente pasada no duplica la alerta",
    async () => {

        const { serverId, agentId } =
            await crearAgente();

        await saveStats(
            agentId,
            {
                cpu: 95,
                ram: 10,
                disk: 10
            }
        );

        await evaluateMetricAlerts();
        await evaluateMetricAlerts();

        assert.equal(
            (
                await alertas(
                    serverId,
                    "CPU_HIGH"
                )
            ).length,
            1
        );

    }
);

test(
    "bajar del umbral resuelve la alerta",
    async () => {

        const { serverId, agentId } =
            await crearAgente();

        await saveStats(
            agentId,
            {
                cpu: 95,
                ram: 10,
                disk: 10
            }
        );

        await evaluateMetricAlerts();

        await saveStats(
            agentId,
            {
                cpu: 20,
                ram: 10,
                disk: 10
            }
        );

        await evaluateMetricAlerts();

        const resultado =
            await alertas(
                serverId,
                "CPU_HIGH"
            );

        assert.equal(
            resultado.length,
            1
        );

        assert.equal(
            resultado[0].is_resolved,
            true
        );

    }
);

test(
    "evaluar sin metricas no crea nada",
    async () => {

        const { serverId } =
            await crearAgente();

        await evaluateMetricAlerts();

        assert.equal(
            (
                await alertas(
                    serverId,
                    "CPU_HIGH"
                )
            ).length,
            0
        );

    }
);
