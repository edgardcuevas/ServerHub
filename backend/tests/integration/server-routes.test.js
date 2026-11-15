/**
 * Pruebas de integracion de las rutas de servidores.
 *
 * Fijan el contrato HTTP del CRUD, la verificacion de la
 * clave administrativa, las metricas y el agente, incluyendo
 * los 404 por propiedad. Tambien comprueban que las rutas que
 * exigen sesion administrativa no se abren sin ella.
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
    createServer,
    verifyServerPassword
} = require(
    "../../src/services/server.service"
);

const {
    createAdminSession
} = require(
    "../../src/services/admin-session.service"
);

const ADMIN_PASSWORD =
    "ClaveAdmin1";

const trackedUserIds = [];
const trackedServerIds = [];

let usuario;
let otroUsuario;
let servidor;
let servidorAjeno;
let agente;
let token;
let tokenAjeno;
let adminToken;

function firmarToken(user) {

    return jwt.sign(
        {
            id: user.id,
            email: user.email
        },
        JWT_SECRET,
        {
            expiresIn: "15m"
        }
    );

}

function autorizado(peticion, valorToken = token) {

    return peticion.set(
        "Authorization",
        "Bearer " + valorToken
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

    servidor =
        await createServer(
            usuario.id,
            {
                name:
                    "servidor-de-rutas",
                description:
                    "servidor principal",
                adminPassword:
                    ADMIN_PASSWORD
            }
        );

    trackedServerIds.push(
        servidor.id
    );

    servidorAjeno =
        await createTestServer({
            userId:
                otroUsuario.id
        });

    trackedServerIds.push(
        servidorAjeno.id
    );

    agente =
        await createTestAgent({
            serverId:
                servidor.id
        });

    token =
        firmarToken(usuario);

    tokenAjeno =
        firmarToken(otroUsuario);

    const sesion =
        await createAdminSession(
            usuario.id,
            servidor.id
        );

    adminToken =
        sesion.token;

});

after(async () => {

    await cleanupTestData({
        userIds: trackedUserIds,
        serverIds: trackedServerIds
    });

    await closeTestPool();

});

test(
    "las rutas de servidores exigen autenticacion",
    async () => {

        const lista =
            await request(app)
                .get("/api/server");

        assert.equal(
            lista.status,
            401
        );

        const alta =
            await request(app)
                .post("/api/server")
                .send({
                    name:
                        "sin-sesion",
                    adminPassword:
                        ADMIN_PASSWORD
                });

        assert.equal(
            alta.status,
            401
        );

    }
);

test(
    "POST /api/server valida y crea sin devolver el hash",
    async () => {

        const invalido =
            await autorizado(
                request(app)
                    .post("/api/server")
            ).send({
                name:
                    "sin-clave"
            });

        assert.equal(
            invalido.status,
            400
        );

        assert.equal(
            invalido.body.success,
            false
        );

        const creado =
            await autorizado(
                request(app)
                    .post("/api/server")
            ).send({
                name:
                    "servidor-http",
                description:
                    "creado por la ruta",
                adminPassword:
                    ADMIN_PASSWORD
            });

        assert.equal(
            creado.status,
            201
        );

        assert.equal(
            creado.body.success,
            true
        );

        assert.equal(
            creado.body.server.name,
            "servidor-http"
        );

        assert.equal(
            creado.body.server.admin_password_hash,
            undefined
        );

        trackedServerIds.push(
            creado.body.server.id
        );

    }
);

test(
    "GET /api/server pagina y no mezcla usuarios",
    async () => {

        const respuesta =
            await autorizado(
                request(app)
                    .get(
                        "/api/server?page=1&limit=2"
                    )
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        assert.equal(
            respuesta.body.page,
            1
        );

        assert.equal(
            respuesta.body.limit,
            2
        );

        assert.ok(
            respuesta.body.total >= 2
        );

        for (
            const server of
            respuesta.body.servers
        ) {

            assert.equal(
                Number(server.user_id),
                usuario.id
            );

            assert.equal(
                server.admin_password_hash,
                undefined
            );

        }

    }
);

test(
    "GET /api/server/:id devuelve 404 si el servidor es ajeno",
    async () => {

        const propio =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidor.id}`
                    )
            );

        assert.equal(
            propio.status,
            200
        );

        assert.equal(
            propio.body.server.id,
            servidor.id
        );

        const ajeno =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidorAjeno.id}`
                    )
            );

        assert.equal(
            ajeno.status,
            404
        );

        assert.equal(
            ajeno.body.success,
            false
        );

    }
);

test(
    "PUT /api/server/:id actualiza y respeta la propiedad",
    async () => {

        const actualizado =
            await autorizado(
                request(app)
                    .put(
                        `/api/server/${servidor.id}`
                    )
            ).send({
                name:
                    "renombrado-por-http",
                description:
                    "nueva",
                status:
                    "maintenance"
            });

        assert.equal(
            actualizado.status,
            200
        );

        assert.equal(
            actualizado.body.server.name,
            "renombrado-por-http"
        );

        assert.equal(
            actualizado.body.server.status,
            "maintenance"
        );

        const ajeno =
            await autorizado(
                request(app)
                    .put(
                        `/api/server/${servidorAjeno.id}`
                    )
            ).send({
                name:
                    "no",
                description:
                    "no",
                status:
                    "offline"
            });

        assert.equal(
            ajeno.status,
            404
        );

    }
);

test(
    "POST /api/server/:id/verify-password distingue acierto y fallo",
    async () => {

        const correcta =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidor.id}/verify-password`
                    )
            ).send({
                password:
                    ADMIN_PASSWORD
            });

        assert.equal(
            correcta.status,
            200
        );

        assert.equal(
            correcta.body.success,
            true
        );

        const incorrecta =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidor.id}/verify-password`
                    )
            ).send({
                password:
                    "ClaveIncorrecta1"
            });

        assert.equal(
            incorrecta.status,
            200
        );

        assert.equal(
            incorrecta.body.success,
            false
        );

        const ajeno =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidorAjeno.id}/verify-password`
                    )
            ).send({
                password:
                    ADMIN_PASSWORD
            });

        assert.equal(
            ajeno.status,
            400
        );

        assert.equal(
            await verifyServerPassword(
                usuario.id,
                servidor.id,
                ADMIN_PASSWORD
            ),
            true
        );

    }
);

test(
    "GET /api/server/:id/metrics y latest responden por propiedad",
    async () => {

        const metricas =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidor.id}/metrics`
                    )
            );

        assert.equal(
            metricas.status,
            200
        );

        assert.deepEqual(
            metricas.body.metrics,
            []
        );

        const metricasAjenas =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidorAjeno.id}/metrics`
                    )
            );

        assert.equal(
            metricasAjenas.status,
            404
        );

        const ultima =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidor.id}/latest`
                    )
            );

        assert.equal(
            ultima.status,
            200
        );

        assert.equal(
            ultima.body.data.serverId,
            servidor.id
        );

        assert.equal(
            ultima.body.data.metrics,
            null
        );

        const ultimaAjena =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidorAjeno.id}/latest`
                    )
            );

        assert.equal(
            ultimaAjena.status,
            404
        );

    }
);

test(
    "GET /api/server/:id/agent devuelve el agente o 404",
    async () => {

        const respuesta =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidor.id}/agent`
                    )
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.agent.id,
            agente.id
        );

        assert.equal(
            respuesta.body.agent.connectionStatus,
            "offline"
        );

        const sinAgente =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidorAjeno.id}/agent`
                    )
            );

        assert.equal(
            sinAgente.status,
            404
        );

    }
);

test(
    "las rutas administrativas exigen sesion y crean el comando",
    async () => {

        const sinSesion =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidor.id}/services`
                    )
            );

        assert.equal(
            sinSesion.status,
            401
        );

        const conSesion =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${servidor.id}/services`
                    )
                    .set(
                        "x-admin-session",
                        adminToken
                    )
            );

        assert.equal(
            conSesion.status,
            201
        );

        assert.equal(
            conSesion.body.success,
            true
        );

        assert.equal(
            conSesion.body.command.command_type,
            "LIST_SERVICES"
        );

        assert.equal(
            Number(conSesion.body.command.agent_id),
            agente.id
        );

        assert.equal(
            conSesion.body.command.status,
            "PENDING"
        );

    }
);

test(
    "POST /api/server/:id/agent/decommission encola la baja",
    async () => {

        const sinSesion =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidor.id}/agent/decommission`
                    )
            );

        assert.equal(
            sinSesion.status,
            401
        );

        const sesionAjena =
            await createAdminSession(
                otroUsuario.id,
                servidorAjeno.id
            );

        const sinAgente =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidorAjeno.id}/agent/decommission`
                    )
                    .set(
                        "x-admin-session",
                        sesionAjena.token
                    ),
                tokenAjeno
            );

        assert.equal(
            sinAgente.status,
            404
        );

        assert.equal(
            sinAgente.body.success,
            false
        );

        const ajeno =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidor.id}/agent/decommission`
                    )
                    .set(
                        "x-admin-session",
                        adminToken
                    ),
                tokenAjeno
            );

        assert.equal(
            ajeno.status,
            401
        );

        const conSesion =
            await autorizado(
                request(app)
                    .post(
                        `/api/server/${servidor.id}/agent/decommission`
                    )
                    .set(
                        "x-admin-session",
                        adminToken
                    )
            );

        assert.equal(
            conSesion.status,
            201
        );

        assert.equal(
            conSesion.body.success,
            true
        );

        assert.equal(
            conSesion.body.command.command_type,
            "DECOMMISSION"
        );

        assert.equal(
            Number(conSesion.body.command.agent_id),
            agente.id
        );

        assert.equal(
            conSesion.body.command.status,
            "PENDING"
        );

    }
);

test(
    "DELETE /api/server/:id elimina el servidor propio",
    async () => {

        const aBorrar =
            await createTestServer({
                userId:
                    usuario.id
            });

        const respuesta =
            await autorizado(
                request(app)
                    .delete(
                        `/api/server/${aBorrar.id}`
                    )
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        const comprobacion =
            await autorizado(
                request(app)
                    .get(
                        `/api/server/${aBorrar.id}`
                    )
            );

        assert.equal(
            comprobacion.status,
            404
        );

    }
);
