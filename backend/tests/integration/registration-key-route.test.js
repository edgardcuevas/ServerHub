/**
 * Contrato HTTP de las claves de registro.
 *
 * H-05: crear una clave para un servidor que ya tiene agente
 * devolvia 500. Ahora es 409. Un servidor ajeno sigue siendo
 * 404 y un servidor libre sigue creando la clave.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const jwt =
    require("jsonwebtoken");

const request =
    require("supertest");

const {
    verifyTestConnection,
    createTestUser,
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
} = require(
    "../helpers/database.helper"
);

const app =
    require("../../src/app");

const {
    JWT_SECRET
} = require(
    "../../src/config/env"
);

const {
    createServer
} = require(
    "../../src/services/server.service"
);

const ADMIN_PASSWORD =
    "ClaveAdmin1";

const trackedUserIds = [];
const trackedServerIds = [];

let usuario;
let otroUsuario;
let servidorConAgente;
let servidorAjeno;
let servidorLibre;
let token;

function autorizado(peticion) {

    return peticion.set(
        "Authorization",
        "Bearer " + token
    );

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    usuario =
        await createTestUser();

    otroUsuario =
        await createTestUser();

    trackedUserIds.push(
        usuario.id,
        otroUsuario.id
    );

    servidorConAgente =
        await createServer(
            usuario.id,
            {
                name: "servidor-con-agente",
                adminPassword:
                    ADMIN_PASSWORD
            }
        );

    servidorLibre =
        await createServer(
            usuario.id,
            {
                name: "servidor-libre",
                adminPassword:
                    ADMIN_PASSWORD
            }
        );

    servidorAjeno =
        await createTestServer({
            userId: otroUsuario.id
        });

    trackedServerIds.push(
        servidorConAgente.id,
        servidorLibre.id,
        servidorAjeno.id
    );

    await createTestAgent({
        serverId:
            servidorConAgente.id
    });

    token =
        jwt.sign(
            {
                id: usuario.id,
                email: usuario.email
            },
            JWT_SECRET,
            {
                expiresIn: "15m"
            }
        );

});

after(async () => {

    await cleanupTestData({
        userIds: trackedUserIds,
        serverIds: trackedServerIds
    });

    await closeTestPool();

});

test(
    "crear una clave exige autenticacion",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/registration-keys")
                .send({
                    serverId:
                        servidorLibre.id
                });

        assert.equal(
            respuesta.status,
            401
        );

    }
);

test(
    "un servidor con agente responde 409, no 500",
    async () => {

        const respuesta =
            await autorizado(
                request(app)
                    .post("/api/registration-keys")
            ).send({
                serverId:
                    servidorConAgente.id
            });

        assert.equal(
            respuesta.status,
            409
        );

        assert.equal(
            respuesta.body.success,
            false
        );

        assert.match(
            respuesta.body.message,
            /ya tiene un agente/
        );

    }
);

test(
    "un servidor ajeno responde 404",
    async () => {

        const respuesta =
            await autorizado(
                request(app)
                    .post("/api/registration-keys")
            ).send({
                serverId:
                    servidorAjeno.id
            });

        assert.equal(
            respuesta.status,
            404
        );

        assert.equal(
            respuesta.body.success,
            false
        );

    }
);

test(
    "un servidor libre crea la clave",
    async () => {

        const respuesta =
            await autorizado(
                request(app)
                    .post("/api/registration-keys")
            ).send({
                serverId:
                    servidorLibre.id
            });

        assert.equal(
            respuesta.status,
            201
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        assert.equal(
            typeof respuesta.body.key
                .registration_key,
            "string"
        );

        /**
         * El comando de un solo comando se arma en el backend:
         * la UI no debe adivinar la URL publica.
         */
        const comando =
            respuesta.body.install
                ?.command;

        assert.equal(
            typeof comando,
            "string"
        );

        assert.match(
            comando,
            /\/api\/agent\/install\.sh/
        );

        assert.ok(
            comando.includes(
                respuesta.body.key
                    .registration_key
            )
        );

        assert.match(
            comando,
            /--api-url https?:\/\//
        );

    }
);
