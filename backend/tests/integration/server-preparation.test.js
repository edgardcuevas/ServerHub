/**
 * Preparacion del servidor: estado, avance por pasos, bloqueo,
 * reintento y vencimiento.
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
    resolveStalePreparations
} = require(
    "../../src/services/server-preparation.service"
);

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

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
    agente,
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
                agente.agent_token,
            "X-Agent-Timestamp":
                String(timestamp),
            "X-Agent-Nonce": nonce,
            "X-Agent-Signature":
                firmarPeticion({
                    secret:
                        agente.agent_secret,
                    method: "POST",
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

async function crearContexto() {

    const usuario =
        await createTestUser();

    const servidor =
        await createTestServer({
            userId: usuario.id
        });

    const agente =
        await createTestAgent({
            serverId: servidor.id
        });

    await getTestPool().query(
        `
        UPDATE agents
        SET
            version = '1.1.0',
            last_seen = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [agente.id]
    );

    const admin =
        await createAdminSession(
            usuario.id,
            servidor.id
        );

    trackedUserIds.push(usuario.id);
    trackedServerIds.push(servidor.id);
    trackedAgentIds.push(agente.id);

    return {
        usuario,
        servidor,
        agente,
        adminToken: admin.token,
        token: firmarToken(usuario)
    };

}

async function estado(ctx) {

    return request(app)
        .get(
            `/api/server/${ctx.servidor.id}/preparation`
        )
        .set(
            "Authorization",
            `Bearer ${ctx.token}`
        )
        .set(
            "X-Admin-Session",
            ctx.adminToken
        );

}

async function preparar(ctx, mode = "FULL") {

    return request(app)
        .post(
            `/api/server/${ctx.servidor.id}/preparation`
        )
        .set(
            "Authorization",
            `Bearer ${ctx.token}`
        )
        .set(
            "X-Admin-Session",
            ctx.adminToken
        )
        .send({ mode });

}

async function reintentar(ctx, step) {

    return request(app)
        .post(
            `/api/server/${ctx.servidor.id}/preparation/steps/${step}/retry`
        )
        .set(
            "Authorization",
            `Bearer ${ctx.token}`
        )
        .set(
            "X-Admin-Session",
            ctx.adminToken
        );

}

async function comandosDe(
    preparationId
) {

    const result =
        await getTestPool().query(
            `
            SELECT *
            FROM agent_commands
            WHERE command_type = 'PREPARE_SERVER'
            AND payload->>'preparationId' = $1
            ORDER BY id ASC
            `,
            [String(preparationId)]
        );

    return result.rows;

}

async function completar(
    ctx,
    commandId,
    payload
) {

    return enviarFirmado(
        "/api/agent/commands/complete",
        ctx.agente,
        {
            commandId,
            ...payload
        }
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
        userIds: trackedUserIds,
        serverIds: trackedServerIds,
        agentIds: trackedAgentIds
    });

    await closeTestPool();

});

test(
    "el estado inicial deja preparar y muestra el agente",
    async () => {

        const ctx =
            await crearContexto();

        const respuesta =
            await estado(ctx);

        assert.equal(respuesta.status, 200);
        assert.equal(respuesta.body.preparation, null);
        assert.equal(respuesta.body.canStart, true);
        assert.equal(respuesta.body.reason, null);
        assert.equal(
            respuesta.body.agent.supported,
            true
        );
        assert.equal(
            respuesta.body.agent.online,
            true
        );

    }
);

test(
    "preparar crea la receta completa y encola el primer paso",
    async () => {

        const ctx =
            await crearContexto();

        const respuesta =
            await preparar(ctx);

        assert.equal(respuesta.status, 201);

        const {
            preparation,
            steps
        } = respuesta.body;

        assert.equal(
            preparation.status,
            "RUNNING"
        );
        assert.equal(
            preparation.current_step,
            "inspect"
        );
        assert.equal(steps.length, 8);
        assert.equal(steps[0].step, "inspect");
        assert.equal(steps[0].status, "RUNNING");
        assert.equal(steps[1].status, "PENDING");

        const comandos =
            await comandosDe(
                preparation.id
            );

        assert.equal(comandos.length, 1);
        assert.equal(
            comandos[0].status,
            "PENDING"
        );
        assert.equal(
            comandos[0].payload.step,
            "inspect"
        );

    }
);

test(
    "el modo inspection solo crea el paso de lectura",
    async () => {

        const ctx =
            await crearContexto();

        const respuesta =
            await preparar(ctx, "INSPECT");

        assert.equal(respuesta.status, 201);
        assert.equal(
            respuesta.body.steps.length,
            1
        );
        assert.equal(
            respuesta.body.preparation.mode,
            "INSPECT"
        );

    }
);

test(
    "una segunda preparacion viva se rechaza",
    async () => {

        const ctx =
            await crearContexto();

        await preparar(ctx);

        const segunda =
            await preparar(ctx);

        assert.equal(segunda.status, 409);

    }
);

test(
    "no se reintenta una ejecucion antigua si hay otra viva",
    async () => {

        const ctx =
            await crearContexto();

        const primera =
            await preparar(ctx);

        const comandos =
            await comandosDe(
                primera.body.preparation.id
            );

        await completar(
            ctx,
            comandos[0].id,
            {
                result: {
                    status: "BLOCKED",
                    step: "inspect",
                    summary: { motivo: "puerto ocupado" }
                }
            }
        );

        const segunda =
            await preparar(ctx);

        assert.equal(segunda.status, 201);

        const reintento =
            await reintentar(ctx, "inspect");

        assert.equal(reintento.status, 409);

    }
);

test(
    "completar un paso encola el siguiente y guarda avisos",
    async () => {

        const ctx =
            await crearContexto();

        const inicio =
            await preparar(ctx);

        const comandos =
            await comandosDe(
                inicio.body.preparation.id
            );

        const completado =
            await completar(
                ctx,
                comandos[0].id,
                {
                    result: {
                        status: "COMPLETED",
                        step: "inspect",
                        summary: {
                            distro: "Ubuntu"
                        },
                        warnings: [
                            {
                                code: "reinicio_pendiente"
                            }
                        ],
                        requiresReboot: false
                    }
                }
            );

        assert.equal(completado.status, 200);

        const despues =
            await estado(ctx);

        const porPaso = Object.fromEntries(
            despues.body.steps.map(
                paso => [paso.step, paso]
            )
        );

        assert.equal(
            porPaso.inspect.status,
            "COMPLETED"
        );
        assert.equal(
            porPaso.packages.status,
            "RUNNING"
        );
        assert.equal(
            despues.body.preparation.current_step,
            "packages"
        );
        assert.deepEqual(
            despues.body.preparation.warnings,
            [{ code: "reinicio_pendiente" }]
        );

        const siguientes =
            await comandosDe(
                inicio.body.preparation.id
            );

        assert.equal(siguientes.length, 2);
        assert.equal(
            siguientes[1].payload.step,
            "packages"
        );

    }
);

test(
    "un preflight bloqueado detiene la receta sin avanzar",
    async () => {

        const ctx =
            await crearContexto();

        const inicio =
            await preparar(ctx);

        const comandos =
            await comandosDe(
                inicio.body.preparation.id
            );

        await completar(
            ctx,
            comandos[0].id,
            {
                result: {
                    status: "BLOCKED",
                    step: "inspect",
                    summary: {
                        preflight: {
                            bloqueos: [
                                {
                                    code:
                                        "puerto_80_ocupado"
                                }
                            ]
                        }
                    }
                }
            }
        );

        const despues =
            await estado(ctx);

        assert.equal(
            despues.body.preparation.status,
            "BLOCKED"
        );
        assert.equal(
            despues.body.steps[0].status,
            "BLOCKED"
        );
        assert.equal(
            despues.body.steps[1].status,
            "PENDING"
        );

        const siguiente =
            await comandosDe(
                inicio.body.preparation.id
            );

        assert.equal(siguiente.length, 1);

        const reintento =
            await reintentar(ctx, "inspect");

        assert.equal(reintento.status, 200);
        assert.equal(
            reintento.body.preparation.status,
            "RUNNING"
        );
        assert.equal(
            reintento.body.steps[0].status,
            "RUNNING"
        );

    }
);

test(
    "un comando fallido marca el paso y la preparacion",
    async () => {

        const ctx =
            await crearContexto();

        const inicio =
            await preparar(ctx);

        const comandos =
            await comandosDe(
                inicio.body.preparation.id
            );

        await completar(
            ctx,
            comandos[0].id,
            {
                status: "FAILED",
                result: {
                    error: "boom"
                }
            }
        );

        const despues =
            await estado(ctx);

        assert.equal(
            despues.body.preparation.status,
            "FAILED"
        );
        assert.equal(
            despues.body.preparation.error,
            "boom"
        );
        assert.equal(
            despues.body.steps[0].status,
            "FAILED"
        );

    }
);

test(
    "solo se reintenta el paso fallido o bloqueado",
    async () => {

        const ctx =
            await crearContexto();

        await preparar(ctx);

        const pendiente =
            await reintentar(ctx, "packages");

        assert.equal(pendiente.status, 409);

        const desconocido =
            await reintentar(ctx, "borrar-todo");

        assert.equal(desconocido.status, 400);

        const sinFallo =
            await reintentar(ctx, "inspect");

        assert.equal(sinFallo.status, 409);

    }
);

test(
    "completar el ultimo paso cierra la preparacion",
    async () => {

        const ctx =
            await crearContexto();

        const inicio =
            await preparar(ctx, "INSPECT");

        const comandos =
            await comandosDe(
                inicio.body.preparation.id
            );

        await completar(
            ctx,
            comandos[0].id,
            {
                result: {
                    status: "COMPLETED",
                    step: "inspect",
                    summary: { ok: true }
                }
            }
        );

        const despues =
            await estado(ctx);

        assert.equal(
            despues.body.preparation.status,
            "COMPLETED"
        );
        assert.equal(
            despues.body.preparation.current_step,
            null
        );
        assert.equal(
            despues.body.steps[0].status,
            "COMPLETED"
        );

    }
);

test(
    "el gate rechaza un agente anterior a 1.1.0",
    async () => {

        const ctx =
            await crearContexto();

        await getTestPool().query(
            `
            UPDATE agents
            SET version = '1.0.1'
            WHERE id = $1
            `,
            [ctx.agente.id]
        );

        const lectura =
            await estado(ctx);

        assert.equal(
            lectura.body.canStart,
            false
        );
        assert.match(
            lectura.body.reason,
            /1\.1\.0/
        );

        const intento =
            await preparar(ctx);

        assert.equal(intento.status, 409);

    }
);

test(
    "un agente offline no puede iniciar",
    async () => {

        const ctx =
            await crearContexto();

        await getTestPool().query(
            `
            UPDATE agents
            SET last_seen =
                CURRENT_TIMESTAMP -
                INTERVAL '5 minutes'
            WHERE id = $1
            `,
            [ctx.agente.id]
        );

        const intento =
            await preparar(ctx);

        assert.equal(intento.status, 409);

    }
);

test(
    "un paso vencido pasa a FAILED y se puede reintentar",
    async () => {

        const ctx =
            await crearContexto();

        const inicio =
            await preparar(ctx);

        await getTestPool().query(
            `
            UPDATE server_preparation_steps
            SET started_at =
                CURRENT_TIMESTAMP -
                INTERVAL '31 minutes'
            WHERE preparation_id = $1
            `,
            [inicio.body.preparation.id]
        );

        const resumen =
            await resolveStalePreparations();

        assert.ok(resumen.timedOut >= 1);

        const despues =
            await estado(ctx);

        assert.equal(
            despues.body.preparation.status,
            "FAILED"
        );
        assert.equal(
            despues.body.steps[0].status,
            "FAILED"
        );

        const comandos =
            await comandosDe(
                inicio.body.preparation.id
            );

        assert.equal(
            comandos[0].status,
            "FAILED"
        );

        await completar(
            ctx,
            comandos[0].id,
            {
                result: {
                    status: "COMPLETED",
                    step: "inspect"
                }
            }
        );

        const tardio =
            await estado(ctx);

        assert.equal(
            tardio.body.preparation.status,
            "FAILED"
        );

        const reintento =
            await reintentar(ctx, "inspect");

        assert.equal(reintento.status, 200);
        assert.equal(
            reintento.body.preparation.status,
            "RUNNING"
        );

    }
);

test(
    "otro usuario no puede ver ni lanzar la preparacion",
    async () => {

        const ctx =
            await crearContexto();

        const otro =
            await crearContexto();

        const lectura =
            await request(app)
                .get(
                    `/api/server/${ctx.servidor.id}/preparation`
                )
                .set(
                    "Authorization",
                    `Bearer ${otro.token}`
                )
                .set(
                    "X-Admin-Session",
                    otro.adminToken
                );

        assert.equal(lectura.status, 401);

        const sinSesion =
            await request(app)
                .post(
                    `/api/server/${ctx.servidor.id}/preparation`
                )
                .set(
                    "Authorization",
                    `Bearer ${ctx.token}`
                );

        assert.equal(sinSesion.status, 401);

    }
);

test(
    "la preparacion queda auditada",
    async () => {

        const ctx =
            await crearContexto();

        await preparar(ctx);

        const result =
            await getTestPool().query(
                `
                SELECT details
                FROM audit_logs
                WHERE event_type = 'PREPARATION_STARTED'
                AND details->>'serverId' = $1
                `,
                [String(ctx.servidor.id)]
            );

        assert.equal(result.rows.length, 1);
        assert.equal(
            result.rows[0].details.mode,
            "FULL"
        );

    }
);
