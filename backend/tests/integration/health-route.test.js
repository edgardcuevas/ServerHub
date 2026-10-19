/**
 * La ruta real /api/health contra la base de pruebas.
 *
 * El caso de base caida (503) se cubre en la prueba unitaria
 * del controlador; aqui se comprueba que con la base viva la
 * ruta montada responde y que el pool viene en el cuerpo.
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
    closeTestPool
} = require("../helpers/database.helper");

const request =
    require("supertest");

const app =
    require("../../src/app");

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

});

after(async () => {

    await closeTestPool();

});

test(
    "GET /api/health responde 200 con el pool",
    async () => {

        const response =
            await request(app)
                .get("/api/health");

        assert.equal(
            response.status,
            200
        );

        assert.equal(
            response.body.database,
            "connected"
        );

        assert.equal(
            typeof response.body.pool.total,
            "number"
        );

        assert.equal(
            typeof response.body.pool.waiting,
            "number"
        );

    }
);
