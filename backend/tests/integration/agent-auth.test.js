/**
 * Autenticacion de agente en modo legacy.
 *
 * Fija la convivencia durante el rollout: los agentes nuevos
 * mandan la firma que cubre metodo y ruta, y los antiguos
 * siguen entrando con la firma del cuerpo. Un token de agente
 * ajeno no puede usar la transferencia de otro servidor.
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

const request =
    require("supertest");

const {
    verifyTestConnection,
    getTestPool,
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
    firmarCuerpoLegacy,
    payloadDeFirma
} = require(
    "../../src/utils/agent-signature.util"
);

let usuario;
let servidor;
let agente;
let otroUsuario;
let otroServidor;
let otroAgente;

const TRANSFER_IDS = [];

function crearFirma({
    token,
    secret,
    method = "POST",
    path,
    timestamp = Date.now(),
    nonce = crypto
        .randomBytes(16)
        .toString("hex")
}) {

    return {
        timestamp,
        nonce,
        headers: {
            "X-Agent-Token": token,
            "X-Agent-Timestamp":
                String(timestamp),
            "X-Agent-Nonce": nonce,
            "X-Agent-Signature":
                firmarPeticion({
                    secret,
                    method,
                    path,
                    timestamp,
                    nonce
                })
        }
    };

}

function enviarFirmado(
    path,
    firma,
    extra = {}
) {

    return request(app)
        .post(path)
        .set(firma.headers)
        .send({
            timestamp: firma.timestamp,
            nonce: firma.nonce,
            ...extra
        });

}

async function crearTransferencia(
    serverId,
    userId
) {

    const transferId =
        crypto.randomUUID();

    await getTestPool().query(
        `
        INSERT INTO file_transfers
        (
            transfer_id,
            server_id,
            user_id,
            direction,
            file_name,
            file_path
        )
        VALUES ($1, $2, $3, 'UPLOAD', 'archivo.txt', '/tmp/archivo.txt')
        `,
        [
            transferId,
            serverId,
            userId
        ]
    );

    TRANSFER_IDS.push(transferId);

    return transferId;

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

    otroUsuario =
        await createTestUser();

    otroServidor =
        await createTestServer({
            userId: otroUsuario.id
        });

    otroAgente =
        await createTestAgent({
            serverId: otroServidor.id
        });

});

after(async () => {

    if (TRANSFER_IDS.length) {

        await getTestPool().query(
            `
            DELETE FROM file_transfers
            WHERE transfer_id = ANY($1::uuid[])
            `,
            [TRANSFER_IDS]
        );

    }

    await cleanupTestData({
        userIds: [
            usuario.id,
            otroUsuario.id
        ],
        serverIds: [
            servidor.id,
            otroServidor.id
        ],
        agentIds: [
            agente.id,
            otroAgente.id
        ]
    });

});

test(
    "una firma nueva valida entra por un endpoint de agente",
    async () => {

        const firma = crearFirma({
            token: agente.agent_token,
            secret: agente.agent_secret,
            path: "/api/agent/token-info"
        });

        const respuesta =
            await enviarFirmado(
                "/api/agent/token-info",
                firma
            );

        assert.equal(
            respuesta.status,
            200
        );

    }
);

test(
    "en legacy la firma antigua del cuerpo sigue entrando",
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
            200
        );

    }
);

test(
    "una firma de otra ruta no sirve",
    async () => {

        const firma = crearFirma({
            token: agente.agent_token,
            secret: agente.agent_secret,
            path: "/api/agent/heartbeat"
        });

        const respuesta =
            await enviarFirmado(
                "/api/agent/token-info",
                firma
            );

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
    "reutilizar el mismo nonce da 401",
    async () => {

        const firma = crearFirma({
            token: agente.agent_token,
            secret: agente.agent_secret,
            path: "/api/agent/token-info"
        });

        const primera =
            await enviarFirmado(
                "/api/agent/token-info",
                firma
            );

        const segunda =
            await enviarFirmado(
                "/api/agent/token-info",
                firma
            );

        assert.equal(
            primera.status,
            200
        );

        assert.equal(
            segunda.status,
            401
        );

        assert.equal(
            segunda.body.message,
            "Petición duplicada"
        );

    }
);

test(
    "un timestamp fuera de la ventana da 401",
    async () => {

        const firma = crearFirma({
            token: agente.agent_token,
            secret: agente.agent_secret,
            path: "/api/agent/token-info",
            timestamp:
                Date.now() - 31000
        });

        const respuesta =
            await enviarFirmado(
                "/api/agent/token-info",
                firma
            );

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Petición expirada"
        );

    }
);

test(
    "el payload nuevo no deja reutilizar metodo ni ruta",
    () => {

        const base = {
            method: "POST",
            path: "/api/agent/token-info",
            timestamp: 1,
            nonce: "a".repeat(32)
        };

        assert.notEqual(
            payloadDeFirma(base),
            payloadDeFirma({
                ...base,
                method: "GET"
            })
        );

        assert.notEqual(
            payloadDeFirma(base),
            payloadDeFirma({
                ...base,
                path: "/api/agent/stats"
            })
        );

    }
);

test(
    "un agente no puede usar la subida de otro servidor",
    async () => {

        const transferId =
            await crearTransferencia(
                servidor.id,
                usuario.id
            );

        const ruta =
            `/api/transfers/upload-stream/${transferId}`;

        const firma = crearFirma({
            token: otroAgente.agent_token,
            secret: otroAgente.agent_secret,
            path: ruta
        });

        const respuesta =
            await request(app)
                .post(ruta)
                .set(firma.headers);

        assert.equal(
            respuesta.status,
            403
        );

        assert.equal(
            respuesta.body.message,
            "El agente no pertenece a esta transferencia"
        );

    }
);

test(
    "el agente correcto pasa la comprobacion de servidor",
    async () => {

        const transferId =
            await crearTransferencia(
                servidor.id,
                usuario.id
            );

        const ruta =
            `/api/transfers/upload-stream/${transferId}`;

        const firma = crearFirma({
            token: agente.agent_token,
            secret: agente.agent_secret,
            path: ruta
        });

        const respuesta =
            await request(app)
                .post(ruta)
                .set(firma.headers);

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
