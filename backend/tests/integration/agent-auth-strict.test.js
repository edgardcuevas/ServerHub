/**
 * Autenticacion de agente en modo strict.
 *
 * El modo se fija antes de cargar la app. En strict solo vale
 * la firma nueva: la firma del cuerpo y los streams que solo
 * llevan token dejan de aceptarse.
 */

process.env.AGENT_AUTH_MODE = "strict";

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const crypto =
    require("node:crypto");

const request =
    require("supertest");

const {
    verifyTestConnection,
    createTestUser,
    createTestServer,
    createTestAgent,
    cleanupTestData
} = require(
    "../helpers/database.helper"
);

const app =
    require("../../src/app");

const {
    firmarPeticion,
    firmarCuerpoLegacy
} = require(
    "../../src/utils/agent-signature.util"
);

let usuario;
let servidor;
let agente;

function firmaNueva({
    path,
    token = agente.agent_token,
    secret = agente.agent_secret
}) {

    const timestamp = Date.now();

    const nonce = crypto
        .randomBytes(16)
        .toString("hex");

    return {
        timestamp,
        nonce,
        headers: {
            "X-Agent-Token": token,
            "X-Agent-Signature":
                firmarPeticion({
                    secret,
                    method: "POST",
                    path,
                    timestamp,
                    nonce
                })
        }
    };

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    usuario = await createTestUser();

    servidor =
        await createTestServer({
            userId: usuario.id
        });

    agente =
        await createTestAgent({
            serverId: servidor.id
        });

});

after(async () => {

    await cleanupTestData({
        userIds: [usuario.id],
        serverIds: [servidor.id],
        agentIds: [agente.id]
    });

});

test(
    "la firma nueva pasa en strict",
    async () => {

        const firma = firmaNueva({
            path: "/api/agent/token-info"
        });

        const respuesta =
            await request(app)
                .post("/api/agent/token-info")
                .set(firma.headers)
                .send({
                    timestamp: firma.timestamp,
                    nonce: firma.nonce
                });

        assert.equal(
            respuesta.status,
            200
        );

    }
);

test(
    "la firma antigua del cuerpo ya no pasa",
    async () => {

        const cuerpo = {
            timestamp: Date.now(),
            nonce: crypto
                .randomBytes(16)
                .toString("hex")
        };

        const respuesta =
            await request(app)
                .post("/api/agent/token-info")
                .set({
                    "X-Agent-Token":
                        agente.agent_token,
                    "X-Agent-Signature":
                        firmarCuerpoLegacy({
                            secret:
                                agente.agent_secret,
                            body: cuerpo
                        })
                })
                .send(cuerpo);

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Firma inválida"
        );

    }
);

test(
    "un stream que solo lleva token da 401",
    async () => {

        const ruta =
            "/api/transfers/upload-stream/" +
            crypto.randomUUID();

        const respuesta =
            await request(app)
                .post(ruta)
                .set(
                    "X-Agent-Token",
                    agente.agent_token
                );

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Credenciales del agente requeridas"
        );

    }
);

test(
    "un stream sin nonce da 401",
    async () => {

        const ruta =
            "/api/transfers/upload-stream/" +
            crypto.randomUUID();

        const respuesta =
            await request(app)
                .post(ruta)
                .set({
                    "X-Agent-Token":
                        agente.agent_token,
                    "X-Agent-Timestamp":
                        String(Date.now()),
                    "X-Agent-Signature":
                        "a".repeat(64)
                });

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Nonce inválido"
        );

    }
);

test(
    "un stream con firma valida pasa la autenticacion",
    async () => {

        const transferId =
            crypto.randomUUID();

        const ruta =
            `/api/transfers/upload-stream/${transferId}`;

        const firma = firmaNueva({
            path: ruta
        });

        const respuesta =
            await request(app)
                .post(ruta)
                .set({
                    ...firma.headers,
                    "X-Agent-Timestamp":
                        String(firma.timestamp),
                    "X-Agent-Nonce":
                        firma.nonce
                });

        assert.equal(
            respuesta.status,
            404
        );

        assert.equal(
            respuesta.body.message,
            "Transferencia no encontrada"
        );

    }
);
