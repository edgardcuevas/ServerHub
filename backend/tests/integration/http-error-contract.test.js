/**
 * Contrato de error de la API.
 *
 * Fija que toda respuesta de error sea JSON, sin HTML ni stack
 * traces: rutas inexistentes, JSON mal formado y cuerpos
 * demasiado grandes. Los errores de negocio concretos se
 * cubren en sus propias pruebas de integracion.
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
    "una ruta inexistente responde 404 JSON",
    async () => {

        const respuesta =
            await request(app)
                .get("/api/ruta-que-no-existe");

        assert.equal(
            respuesta.status,
            404
        );

        assert.match(
            respuesta.headers["content-type"],
            /application\/json/
        );

        assert.equal(
            respuesta.body.success,
            false
        );

        assert.equal(
            respuesta.body.code,
            "NOT_FOUND"
        );

    }
);

test(
    "un JSON mal formado responde 400 JSON, no HTML",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .set(
                    "Content-Type",
                    "application/json"
                )
                .send('{"email":');

        assert.equal(
            respuesta.status,
            400
        );

        assert.match(
            respuesta.headers["content-type"],
            /application\/json/
        );

        assert.equal(
            respuesta.body.success,
            false
        );

        assert.equal(
            respuesta.body.code,
            "INVALID_JSON"
        );

        assert.equal(
            respuesta.text.includes(
                "<!DOCTYPE"
            ),
            false
        );

        assert.equal(
            respuesta.text.includes(
                "SyntaxError"
            ),
            false
        );

        assert.equal(
            respuesta.body.stack,
            undefined
        );

    }
);

test(
    "un cuerpo demasiado grande responde 413 JSON",
    async () => {

        const relleno =
            "x".repeat(
                25 * 1024 * 1024 + 1024
            );

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .set(
                    "Content-Type",
                    "application/json"
                )
                .send(
                    JSON.stringify({
                        email: relleno
                    })
                );

        assert.equal(
            respuesta.status,
            413
        );

        assert.equal(
            respuesta.body.code,
            "PAYLOAD_TOO_LARGE"
        );

    }
);
