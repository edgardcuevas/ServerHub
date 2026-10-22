/**
 * Pruebas de integracion de las rutas de comandos.
 *
 * Cubre las dos caras reales del contrato:
 * - el agente firma sus peticiones para recoger y cerrar
 *   comandos;
 * - el usuario autenticado solo puede descargar resultados de
 *   comandos de sus propios servidores.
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

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

let usuario;
let servidor;
let agente;
let otroUsuario;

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

function enviarFirmado(
    path,
    agenteDePrueba,
    extra = {}
) {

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
            "X-Agent-Timestamp":
                String(timestamp),
            "X-Agent-Nonce":
                nonce,
            "X-Agent-Signature":
                firmarPeticion({
                    secret:
                        agenteDePrueba.agent_secret,
                    method:
                        "POST",
                    path,
                    timestamp,
                    nonce
                })
        })
        .send({
            timestamp,
            nonce,
            ...extra
        });

}

async function insertarComando(
    agentId,
    options = {}
) {

    const result =
        await getTestPool().query(
            `
            INSERT INTO agent_commands
            (
                agent_id,
                command_type,
                payload,
                status,
                result
            )
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *
            `,
            [
                agentId,
                options.commandType ||
                    "PING",
                options.payload || {},
                options.status ||
                    "PENDING",
                options.result || null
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
            userId:
                usuario.id
        });

    trackedServerIds.push(
        servidor.id
    );

    agente =
        await createTestAgent({
            serverId:
                servidor.id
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
    "un agente sin firma no puede recoger comandos",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/agent/commands/pending")
                .send({});

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.success,
            false
        );

    }
);

test(
    "pending devuelve un comando y lo marca IN_PROGRESS",
    async () => {

        const comando =
            await insertarComando(
                agente.id
            );

        const respuesta =
            await enviarFirmado(
                "/api/agent/commands/pending",
                agente
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.command.id,
            comando.id
        );

        assert.equal(
            respuesta.body.command.status,
            "IN_PROGRESS"
        );

        const segunda =
            await enviarFirmado(
                "/api/agent/commands/pending",
                agente
            );

        assert.equal(
            segunda.status,
            200
        );

        assert.equal(
            segunda.body.command,
            null
        );

    }
);

test(
    "pending-batch devuelve varios comandos en orden",
    async () => {

        const primero =
            await insertarComando(
                agente.id,
                {
                    commandType:
                        "LIST_SERVICES"
                }
            );

        const segundo =
            await insertarComando(
                agente.id,
                {
                    commandType:
                        "FILE_BROWSER",
                    payload: {
                        path:
                            "/var/log"
                    }
                }
            );

        const respuesta =
            await enviarFirmado(
                "/api/agent/commands/pending-batch",
                agente
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.deepEqual(
            respuesta.body.commands.map(
                comando => comando.id
            ),
            [
                primero.id,
                segundo.id
            ]
        );

        for (
            const comando of
            respuesta.body.commands
        ) {

            assert.equal(
                comando.status,
                "IN_PROGRESS"
            );

        }

    }
);

test(
    "complete guarda estado, resultado y fecha",
    async () => {

        const comando =
            await insertarComando(
                agente.id,
                {
                    status:
                        "IN_PROGRESS"
                }
            );

        const respuesta =
            await enviarFirmado(
                "/api/agent/commands/complete",
                agente,
                {
                    commandId:
                        comando.id,
                    result: {
                        hecho:
                            true
                    }
                }
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.command.status,
            "COMPLETED"
        );

        assert.deepEqual(
            respuesta.body.command.result,
            {
                hecho:
                    true
            }
        );

        assert.ok(
            respuesta.body.command.executed_at
        );

    }
);

test(
    "complete acepta el estado FAILED enviado por el agente",
    async () => {

        const comando =
            await insertarComando(
                agente.id,
                {
                    status:
                        "IN_PROGRESS"
                }
            );

        const respuesta =
            await enviarFirmado(
                "/api/agent/commands/complete",
                agente,
                {
                    commandId:
                        comando.id,
                    status:
                        "FAILED",
                    result: {
                        message:
                            "no se pudo"
                    }
                }
            );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.command.status,
            "FAILED"
        );

        assert.equal(
            respuesta.body.command.result.message,
            "no se pudo"
        );

    }
);

test(
    "download devuelve el archivo de un comando propio",
    async () => {

        const contenido =
            Buffer.from(
                "contenido real"
            ).toString("base64");

        const comando =
            await insertarComando(
                agente.id,
                {
                    status:
                        "COMPLETED",
                    result: {
                        fileName:
                            "resultado.txt",
                        content:
                            contenido
                    }
                }
            );

        const respuesta =
            await request(app)
                .get(
                    "/api/agent/commands/download/" +
                    comando.id
                )
                .set(
                    "Authorization",
                    "Bearer " +
                    firmarToken(usuario)
                );

        assert.equal(
            respuesta.status,
            200
        );

        assert.match(
            respuesta.headers[
                "content-disposition"
            ],
            /resultado\.txt/
        );

        assert.equal(
            respuesta.body.toString(),
            "contenido real"
        );

    }
);

test(
    "download no expone comandos de otro usuario ni inexistentes",
    async () => {

        const comando =
            await insertarComando(
                agente.id,
                {
                    status:
                        "COMPLETED",
                    result: {
                        fileName:
                            "privado.txt",
                        content:
                            Buffer.from(
                                "privado"
                            ).toString("base64")
                    }
                }
            );

        const ajeno =
            await request(app)
                .get(
                    "/api/agent/commands/download/" +
                    comando.id
                )
                .set(
                    "Authorization",
                    "Bearer " +
                    firmarToken(otroUsuario)
                );

        assert.equal(
            ajeno.status,
            404
        );

        const inexistente =
            await request(app)
                .get(
                    "/api/agent/commands/download/999999999"
                )
                .set(
                    "Authorization",
                    "Bearer " +
                    firmarToken(usuario)
                );

        assert.equal(
            inexistente.status,
            404
        );

        const sinSesion =
            await request(app)
                .get(
                    "/api/agent/commands/download/" +
                    comando.id
                );

        assert.equal(
            sinSesion.status,
            401
        );

    }
);

test(
    "download solo sirve comandos COMPLETED con resultado",
    async () => {

        const pendiente =
            await insertarComando(
                agente.id,
                {
                    status:
                        "IN_PROGRESS"
                }
            );

        const respuesta =
            await request(app)
                .get(
                    "/api/agent/commands/download/" +
                    pendiente.id
                )
                .set(
                    "Authorization",
                    "Bearer " +
                    firmarToken(usuario)
                );

        assert.equal(
            respuesta.status,
            404
        );

    }
);
