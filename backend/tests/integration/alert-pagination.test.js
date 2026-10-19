/**
 * Pruebas de paginacion de alertas.
 *
 * Antes getAlerts y getActiveAlerts devolvian el historico
 * completo: con 10.000 alertas, 10.000 filas por peticion.
 * Ahora la pagina por defecto es 100, el maximo 200 y el
 * cursor sigue siendo created_at.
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
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    getAlerts,
    getActiveAlerts
} = require(
    "../../src/services/alert.service"
);

const TRACKED_USER_IDS = [];
const TRACKED_SERVER_IDS = [];

async function crearServidor() {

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

    return {
        userId: user.id,
        serverId: server.id
    };

}

/**
 * Inserta cantidad alertas, de la mas reciente a la mas
 * antigua, con un segundo de separacion. resolvedEvery = 0
 * las deja todas pendientes.
 */
async function insertarAlertas(
    serverId,
    cantidad,
    resolvedEvery = 5
) {

    await getTestPool().query(
        `
        INSERT INTO alerts
        (
            server_id,
            type,
            message,
            is_resolved,
            created_at
        )
        SELECT
            $1,
            'TEST_ALERT',
            'alerta ' || g,
            CASE
                WHEN $3::int = 0 THEN false
                ELSE g % $3::int = 0
            END,
            NOW() - (g || ' seconds')::interval
        FROM generate_series(1, $2::int) g
        `,
        [
            serverId,
            cantidad,
            resolvedEvery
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

});

after(async () => {

    await cleanupTestData({
        userIds: TRACKED_USER_IDS,
        serverIds: TRACKED_SERVER_IDS
    });

    await closeTestPool();

});

test(
    "con 10.000 alertas devuelve 100 por defecto",
    async () => {

        const { userId, serverId } =
            await crearServidor();

        await insertarAlertas(
            serverId,
            10000
        );

        const pagina =
            await getAlerts(
                userId
            );

        assert.equal(
            pagina.alerts.length,
            100
        );

        assert.ok(
            pagina.nextCursor
        );

    }
);

test(
    "limit=9999 se recorta a 200",
    async () => {

        const { userId, serverId } =
            await crearServidor();

        await insertarAlertas(
            serverId,
            300
        );

        const pagina =
            await getAlerts(
                userId,
                {
                    limit: 9999
                }
            );

        assert.equal(
            pagina.alerts.length,
            200
        );

        assert.equal(
            pagina.limit,
            200
        );

    }
);

test(
    "el cursor devuelve la pagina siguiente sin repetir",
    async () => {

        const { userId, serverId } =
            await crearServidor();

        await insertarAlertas(
            serverId,
            12
        );

        const primera =
            await getAlerts(
                userId,
                {
                    limit: 5
                }
            );

        const segunda =
            await getAlerts(
                userId,
                {
                    limit: 5,
                    cursor:
                        primera.nextCursor
                }
            );

        assert.equal(
            primera.alerts.length,
            5
        );

        assert.equal(
            segunda.alerts.length,
            5
        );

        const ids =
            new Set(
                primera.alerts.map(
                    alerta => alerta.id
                )
            );

        for (
            const alerta of
            segunda.alerts
        ) {

            assert.ok(
                !ids.has(alerta.id),
                "ninguna alerta puede repetirse"
            );

        }

    }
);

test(
    "las activas se paginan y solo traen pendientes",
    async () => {

        const { userId, serverId } =
            await crearServidor();

        await insertarAlertas(
            serverId,
            150,
            0
        );

        await insertarAlertas(
            serverId,
            50,
            1
        );

        const pagina =
            await getActiveAlerts(
                userId
            );

        assert.equal(
            pagina.alerts.length,
            100
        );

        assert.ok(
            pagina.alerts.every(
                alerta =>
                    alerta.is_resolved === false
            )
        );

        const segunda =
            await getActiveAlerts(
                userId,
                {
                    cursor:
                        pagina.nextCursor
                }
            );

        assert.ok(
            segunda.alerts.length > 0
        );

        assert.ok(
            segunda.alerts.every(
                alerta =>
                    alerta.is_resolved === false
            )
        );

    }
);

test(
    "un cursor invalido es un error 400",
    async () => {

        const { userId } =
            await crearServidor();

        await assert.rejects(
            getAlerts(
                userId,
                {
                    cursor: "ayer"
                }
            ),
            error =>
                error.statusCode === 400
        );

    }
);
