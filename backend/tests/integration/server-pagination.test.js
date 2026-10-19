/**
 * Pruebas de paginacion real de servidores.
 *
 * El servicio ya aceptaba page/limit, pero el controlador
 * nunca los pasaba: todo el mundo recibia 50 y no habia forma
 * de saber cuantos servidores existian en total.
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
    createTestUser,
    createTestServer,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    getServers
} = require(
    "../../src/services/server.service"
);

const TRACKED_USER_IDS = [];
const TRACKED_SERVER_IDS = [];

const TOTAL = 120;

let userId = null;

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    const user =
        await createTestUser();

    userId = user.id;

    TRACKED_USER_IDS.push(
        user.id
    );

    for (
        let i = 0;
        i < TOTAL;
        i++
    ) {

        const server =
            await createTestServer({
                userId: user.id
            });

        TRACKED_SERVER_IDS.push(
            server.id
        );

    }

});

after(async () => {

    await cleanupTestData({
        userIds: TRACKED_USER_IDS,
        serverIds: TRACKED_SERVER_IDS
    });

    await closeTestPool();

});

test(
    "la primera pagina devuelve 10 y el total real",
    async () => {

        const pagina =
            await getServers(
                userId,
                {
                    page: 1,
                    limit: 10
                }
            );

        assert.equal(
            pagina.servers.length,
            10
        );

        assert.equal(
            pagina.total,
            TOTAL
        );

        assert.equal(
            pagina.page,
            1
        );

        assert.equal(
            pagina.limit,
            10
        );

    }
);

test(
    "la segunda pagina trae otros 10 distintos",
    async () => {

        const primera =
            await getServers(
                userId,
                {
                    page: 1,
                    limit: 10
                }
            );

        const segunda =
            await getServers(
                userId,
                {
                    page: 2,
                    limit: 10
                }
            );

        const ids =
            new Set(
                primera.servers.map(
                    server => server.id
                )
            );

        assert.equal(
            segunda.servers.length,
            10
        );

        for (
            const server of
            segunda.servers
        ) {

            assert.ok(
                !ids.has(server.id),
                "las paginas no pueden solaparse"
            );

        }

    }
);

test(
    "limit=9999 se recorta a 100",
    async () => {

        const pagina =
            await getServers(
                userId,
                {
                    limit: 9999
                }
            );

        assert.equal(
            pagina.limit,
            100
        );

        assert.equal(
            pagina.servers.length,
            100
        );

        assert.equal(
            pagina.total,
            TOTAL
        );

    }
);

test(
    "page y limit invalidos caen en los valores por defecto",
    async () => {

        const pagina =
            await getServers(
                userId,
                {
                    page: 0,
                    limit: "abc"
                }
            );

        assert.equal(
            pagina.page,
            1
        );

        assert.equal(
            pagina.limit,
            50
        );

        assert.equal(
            pagina.servers.length,
            50
        );

    }
);

test(
    "una pagina fuera de rango devuelve vacio, no error",
    async () => {

        const pagina =
            await getServers(
                userId,
                {
                    page: 99,
                    limit: 10
                }
            );

        assert.deepEqual(
            pagina.servers,
            []
        );

        assert.equal(
            pagina.total,
            TOTAL
        );

    }
);
