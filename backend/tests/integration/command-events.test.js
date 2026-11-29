/**
 * Progreso de comandos: el agente escribe lineas y el panel las
 * lee sin esperar al resultado final.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const crypto =
    require("node:crypto");

const jwt =
    require("jsonwebtoken");

const request =
    require("supertest");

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

const app =
    require("../../src/app");

const {
    JWT_SECRET
} = require(
    "../../src/config/env"
);

const {
    firmarPeticion
} = require(
    "../../src/utils/agent-signature.util"
);

const {
    createAdminSession
} = require(
    "../../src/services/admin-session.service"
);

const {
    getCommandEvents
} = require(
    "../../src/services/command-event.service"
);

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

let usuario;
let otroUsuario;
let servidor;
let otroServidor;
let agente;
let otroAgente;
let adminToken;
let otroAdminToken;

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

function enviarEventos(
    commandId,
    agenteDePrueba,
    events
) {

    const path =
        `/api/agent/commands/${commandId}/events`;

    const timestamp =
        Date.now();

    const nonce =
        crypto
            .randomBytes(16)
            .toString("hex");

    return request(app)
        .post(path)
        .set({
            "X-Agent-Token":
                agenteDePrueba.agent_token,
            "X-Agent-Signature":
                firmarPeticion({
                    secret:
                        agenteDePrueba.agent_secret,
                    method: "POST",
                    path,
                    timestamp,
                    nonce
                })
        })
        .send({
            timestamp,
            nonce,
            events
        });

}

async function insertarComando(agentId) {

    const result =
        await getTestPool().query(
            `
            INSERT INTO agent_commands
            (
                agent_id,
                command_type,
                payload,
                status
            )
            VALUES ($1, $2, $3, $4)
            RETURNING *
            `,
            [
                agentId,
                "PREPARE_SERVER",
                {},
                "IN_PROGRESS"
            ]
        );

    return result.rows[0];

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
        await createTestServer({
            userId: usuario.id
        });

    otroServidor =
        await createTestServer({
            userId: otroUsuario.id
        });

    trackedServerIds.push(
        servidor.id,
        otroServidor.id
    );

    agente =
        await createTestAgent({
            serverId: servidor.id
        });

    otroAgente =
        await createTestAgent({
            serverId: otroServidor.id
        });

    trackedAgentIds.push(
        agente.id,
        otroAgente.id
    );

    adminToken =
        (await createAdminSession(
            usuario.id,
            servidor.id
        )).token;

    otroAdminToken =
        (await createAdminSession(
            otroUsuario.id,
            otroServidor.id
        )).token;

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
    "el agente escribe eventos y se leen en orden",
    async () => {

        const comando =
            await insertarComando(agente.id);

        const escritura =
            await enviarEventos(
                comando.id,
                agente,
                [
                    {
                        seq: 2,
                        stream: "stderr",
                        message: "segunda"
                    },
                    {
                        seq: 1,
                        stream: "stdout",
                        message: "primera"
                    }
                ]
            );

        assert.equal(escritura.status, 202);
        assert.equal(escritura.body.success, true);
        assert.equal(escritura.body.accepted, 2);

        const lectura =
            await request(app)
                .get(
                    `/api/server/${servidor.id}/commands/${comando.id}/events`
                )
                .set(
                    "Authorization",
                    `Bearer ${firmarToken(usuario)}`
                )
                .set(
                    "X-Admin-Session",
                    adminToken
                );

        assert.equal(lectura.status, 200);
        assert.deepEqual(
            lectura.body.events.map(
                evento => evento.message
            ),
            ["primera", "segunda"]
        );
        assert.equal(lectura.body.nextSeq, 2);

    }
);

test(
    "reenviar el mismo seq no duplica lineas",
    async () => {

        const comando =
            await insertarComando(agente.id);

        const events = [
            {
                seq: 1,
                stream: "stdout",
                message: "linea"
            }
        ];

        await enviarEventos(
            comando.id,
            agente,
            events
        );

        const segundo =
            await enviarEventos(
                comando.id,
                agente,
                events
            );

        assert.equal(segundo.status, 202);
        assert.equal(segundo.body.accepted, 0);

        const filas =
            await getTestPool().query(
                `
                SELECT COUNT(*)::int AS total
                FROM agent_command_events
                WHERE command_id = $1
                `,
                [comando.id]
            );

        assert.equal(filas.rows[0].total, 1);

    }
);

test(
    "after devuelve solo las lineas nuevas",
    async () => {

        const comando =
            await insertarComando(agente.id);

        await enviarEventos(
            comando.id,
            agente,
            [
                { seq: 1, stream: "stdout", message: "uno" },
                { seq: 2, stream: "stdout", message: "dos" },
                { seq: 3, stream: "stdout", message: "tres" }
            ]
        );

        const lectura =
            await request(app)
                .get(
                    `/api/server/${servidor.id}/commands/${comando.id}/events?after=1`
                )
                .set(
                    "Authorization",
                    `Bearer ${firmarToken(usuario)}`
                )
                .set(
                    "X-Admin-Session",
                    adminToken
                );

        assert.equal(lectura.status, 200);
        assert.deepEqual(
            lectura.body.events.map(
                evento => evento.seq
            ),
            [2, 3]
        );

    }
);

test(
    "otro agente no puede escribir en un comando ajeno",
    async () => {

        const comando =
            await insertarComando(agente.id);

        const respuesta =
            await enviarEventos(
                comando.id,
                otroAgente,
                [
                    {
                        seq: 1,
                        stream: "stdout",
                        message: "intruso"
                    }
                ]
            );

        assert.equal(respuesta.status, 404);

    }
);

test(
    "otro usuario no puede abrir la sesion administrativa del servidor ajeno",
    async () => {

        const comando =
            await insertarComando(agente.id);

        await enviarEventos(
            comando.id,
            agente,
            [
                {
                    seq: 1,
                    stream: "stdout",
                    message: "privado"
                }
            ]
        );

        const respuesta =
            await request(app)
                .get(
                    `/api/server/${servidor.id}/commands/${comando.id}/events`
                )
                .set(
                    "Authorization",
                    `Bearer ${firmarToken(otroUsuario)}`
                )
                .set(
                    "X-Admin-Session",
                    otroAdminToken
                );

        assert.equal(respuesta.status, 401);

    }
);

test(
    "el servicio rechaza la lectura de un servidor ajeno",
    async () => {

        const comando =
            await insertarComando(agente.id);

        await assert.rejects(
            () =>
                getCommandEvents(
                    otroUsuario.id,
                    servidor.id,
                    comando.id,
                    0
                ),
            error =>
                error.statusCode === 404
        );

    }
);

test(
    "sin sesion administrativa no se lee el log",
    async () => {

        const comando =
            await insertarComando(agente.id);

        const respuesta =
            await request(app)
                .get(
                    `/api/server/${servidor.id}/commands/${comando.id}/events`
                )
                .set(
                    "Authorization",
                    `Bearer ${firmarToken(usuario)}`
                );

        assert.equal(respuesta.status, 401);

    }
);

test(
    "un lote con stream desconocido es 400",
    async () => {

        const comando =
            await insertarComando(agente.id);

        const respuesta =
            await enviarEventos(
                comando.id,
                agente,
                [
                    {
                        seq: 1,
                        stream: "hack",
                        message: "x"
                    }
                ]
            );

        assert.equal(respuesta.status, 400);

    }
);

test(
    "un after no numerico es 400",
    async () => {

        const comando =
            await insertarComando(agente.id);

        const respuesta =
            await request(app)
                .get(
                    `/api/server/${servidor.id}/commands/${comando.id}/events?after=abc`
                )
                .set(
                    "Authorization",
                    `Bearer ${firmarToken(usuario)}`
                )
                .set(
                    "X-Admin-Session",
                    adminToken
                );

        assert.equal(respuesta.status, 400);

    }
);
