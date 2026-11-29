const pool = require("../config/db");

const {
    PREPARATION_STEP_TIMEOUT_MS,
    AGENT_MIN_VERSION
} = require("../config/env");

const {
    createAuditLog
} = require("./audit.service");

const {
    PREPARATION_STEPS,
    PREPARATION_MODES,
    compareVersions,
    isVersionSupported
} = require(
    "../utils/preparation-recipe.util"
);

/** Receta fija. El panel no puede pedir pasos fuera de esta lista. */
const STEPS = PREPARATION_STEPS;

const MODES = PREPARATION_MODES;

const ONLINE_WINDOW_MS =
    2 * 60 * 1000;

const UNIQUE_VIOLATION_CODE =
    "23505";

const TERMINAL_STEP_STATUSES =
    new Set([
        "COMPLETED",
        "FAILED",
        "BLOCKED",
        "SKIPPED"
    ]);

function httpError(
    statusCode,
    message
) {

    const error =
        new Error(message);

    error.statusCode = statusCode;

    return error;

}

function isAgentVersionSupported(
    version,
    minimum = AGENT_MIN_VERSION
) {

    return isVersionSupported(
        version,
        minimum
    );

}

async function getAgent(
    userId,
    serverId
) {

    const result =
        await pool.query(
            `
            SELECT
                a.id,
                a.version,
                a.last_seen
            FROM agents a
            INNER JOIN servers s
                ON s.id = a.server_id
            WHERE s.id = $1
            AND s.user_id = $2
            `,
            [serverId, userId]
        );

    return result.rows[0] || null;

}

function estaOnline(agent) {

    if (!agent.last_seen) {
        return false;
    }

    return (
        Date.now() -
        new Date(agent.last_seen).getTime()
    ) <= ONLINE_WINDOW_MS;

}

async function getLatestPreparation(
    serverId
) {

    const result =
        await pool.query(
            `
            SELECT *
            FROM server_preparations
            WHERE server_id = $1
            ORDER BY created_at DESC, id DESC
            LIMIT 1
            `,
            [serverId]
        );

    return result.rows[0] || null;

}

async function getSteps(
    preparationId
) {

    const result =
        await pool.query(
            `
            SELECT *
            FROM server_preparation_steps
            WHERE preparation_id = $1
            ORDER BY position ASC
            `,
            [preparationId]
        );

    return result.rows;

}

function describirAgente(agent) {

    if (!agent) {
        return null;
    }

    return {
        id: agent.id,
        version: agent.version,
        online: estaOnline(agent),
        supported:
            isAgentVersionSupported(
                agent.version
            ),
        minVersion: AGENT_MIN_VERSION
    };

}

function motivoNoDisponible(
    agentInfo,
    preparation
) {

    if (!agentInfo) {
        return "Este servidor no tiene un agente vinculado";
    }

    if (!agentInfo.online) {
        return "El agente está offline";
    }

    if (!agentInfo.supported) {
        return `Actualiza el agente a la versión ${AGENT_MIN_VERSION} o superior`;
    }

    if (
        preparation &&
        preparation.status === "RUNNING"
    ) {

        return "Ya hay una preparación en curso";

    }

    return null;

}

async function getPreparationState(
    userId,
    serverId
) {

    const agent =
        await getAgent(userId, serverId);

    if (!agent) {

        throw httpError(
            404,
            "Agente no encontrado"
        );

    }

    const preparation =
        await getLatestPreparation(serverId);

    const steps = preparation
        ? await getSteps(preparation.id)
        : [];

    const agentInfo =
        describirAgente(agent);

    const motivo =
        motivoNoDisponible(
            agentInfo,
            preparation
        );

    return {
        preparation,
        steps,
        agent: agentInfo,
        canStart: motivo === null,
        reason: motivo,
        stepsRecipe: STEPS,
        timeoutMs:
            PREPARATION_STEP_TIMEOUT_MS
    };

}

async function crearComandoPaso(
    client,
    preparation,
    step
) {

    const comando =
        await client.query(
            `
            INSERT INTO agent_commands
            (
                agent_id,
                command_type,
                payload
            )
            VALUES ($1, 'PREPARE_SERVER', $2)
            RETURNING id
            `,
            [
                preparation.agent_id,
                {
                    preparationId:
                        preparation.id,
                    step: step.step
                }
            ]
        );

    const commandId =
        comando.rows[0].id;

    await client.query(
        `
        UPDATE server_preparation_steps
        SET
            status = 'RUNNING',
            command_id = $1,
            started_at = CURRENT_TIMESTAMP,
            completed_at = NULL,
            error = NULL
        WHERE id = $2
        `,
        [commandId, step.id]
    );

    await client.query(
        `
        UPDATE server_preparations
        SET
            current_step = $1,
            status = 'RUNNING',
            error = NULL,
            completed_at = NULL
        WHERE id = $2
        `,
        [step.step, preparation.id]
    );

    return commandId;

}

async function startPreparation(
    userId,
    serverId,
    {
        mode = "FULL"
    } = {}
) {

    const modo =
        String(mode).toUpperCase();

    if (!MODES.includes(modo)) {

        throw httpError(
            400,
            "Modo de preparación no válido"
        );

    }

    const agent =
        await getAgent(userId, serverId);

    if (!agent) {

        throw httpError(
            404,
            "Agente no encontrado"
        );

    }

    if (!estaOnline(agent)) {

        throw httpError(
            409,
            "El agente está offline"
        );

    }

    if (
        !isAgentVersionSupported(
            agent.version
        )
    ) {

        throw httpError(
            409,
            `El agente ${agent.version} es anterior a la versión mínima ${AGENT_MIN_VERSION}. Actualízalo antes de preparar el servidor.`
        );

    }

    const viva =
        await pool.query(
            `
            SELECT id
            FROM server_preparations
            WHERE server_id = $1
            AND status = 'RUNNING'
            LIMIT 1
            `,
            [serverId]
        );

    if (viva.rows.length > 0) {

        throw httpError(
            409,
            "Ya hay una preparación en curso"
        );

    }

    const pasos =
        modo === "INSPECT"
            ? ["inspect"]
            : STEPS;

    const client =
        await pool.connect();

    try {

        await client.query("BEGIN");

        const preparacion =
            await client.query(
                `
                INSERT INTO server_preparations
                (
                    server_id,
                    agent_id,
                    requested_by,
                    mode,
                    status,
                    started_at
                )
                VALUES ($1, $2, $3, $4, 'RUNNING', CURRENT_TIMESTAMP)
                RETURNING *
                `,
                [
                    serverId,
                    agent.id,
                    userId,
                    modo
                ]
            );

        const preparation =
            preparacion.rows[0];

        let primero = null;

        for (
            let i = 0;
            i < pasos.length;
            i += 1
        ) {

            const insertado =
                await client.query(
                    `
                    INSERT INTO server_preparation_steps
                    (
                        preparation_id,
                        step,
                        position
                    )
                    VALUES ($1, $2, $3)
                    RETURNING *
                    `,
                    [
                        preparation.id,
                        pasos[i],
                        i
                    ]
                );

            if (i === 0) {
                primero = insertado.rows[0];
            }

        }

        await crearComandoPaso(
            client,
            preparation,
            primero
        );

        await createAuditLog(
            "PREPARATION_STARTED",
            {
                serverId: Number(serverId),
                agentId: agent.id,
                preparationId: preparation.id,
                mode: modo
            },
            client
        );

        await client.query("COMMIT");

    } catch (error) {

        await client.query("ROLLBACK");

        if (
            error.code ===
            UNIQUE_VIOLATION_CODE
        ) {

            throw httpError(
                409,
                "Ya hay una preparación en curso"
            );

        }

        throw error;

    } finally {

        client.release();

    }

    return getPreparationState(
        userId,
        serverId
    );

}

async function retryPreparationStep(
    userId,
    serverId,
    step
) {

    if (!STEPS.includes(step)) {

        throw httpError(
            400,
            "Paso de preparación no válido"
        );

    }

    const agent =
        await getAgent(userId, serverId);

    if (!agent) {

        throw httpError(
            404,
            "Agente no encontrado"
        );

    }

    if (!estaOnline(agent)) {

        throw httpError(
            409,
            "El agente está offline"
        );

    }

    if (
        !isAgentVersionSupported(
            agent.version
        )
    ) {

        throw httpError(
            409,
            `El agente ${agent.version} es anterior a la versión mínima ${AGENT_MIN_VERSION}. Actualízalo antes de reintentar.`
        );

    }

    const client =
        await pool.connect();

    try {

        await client.query("BEGIN");

        const preparacion =
            await client.query(
                `
                SELECT *
                FROM server_preparations
                WHERE server_id = $1
                ORDER BY created_at DESC, id DESC
                LIMIT 1
                FOR UPDATE
                `,
                [serverId]
            );

        const preparation =
            preparacion.rows[0];

        if (
            !preparation ||
            ![
                "FAILED",
                "BLOCKED"
            ].includes(
                preparation.status
            )
        ) {

            throw httpError(
                409,
                "La última preparación no está fallida ni bloqueada"
            );

        }

        const paso =
            await client.query(
                `
                SELECT *
                FROM server_preparation_steps
                WHERE preparation_id = $1
                AND step = $2
                AND status IN ('FAILED', 'BLOCKED')
                FOR UPDATE
                `,
                [preparation.id, step]
            );

        const stepRow =
            paso.rows[0];

        if (!stepRow) {

            throw httpError(
                400,
                "Ese paso no está fallido ni bloqueado"
            );

        }

        await crearComandoPaso(
            client,
            preparation,
            stepRow
        );

        await createAuditLog(
            "PREPARATION_RETRIED",
            {
                serverId: Number(serverId),
                agentId: agent.id,
                preparationId: preparation.id,
                step
            },
            client
        );

        await client.query("COMMIT");

    } catch (error) {

        await client.query("ROLLBACK");

        if (
            error.code ===
            UNIQUE_VIOLATION_CODE
        ) {

            throw httpError(
                409,
                "Ya hay una preparación en curso"
            );

        }

        throw error;

    } finally {

        client.release();

    }

    return getPreparationState(
        userId,
        serverId
    );

}

function interpretarResultado(
    command
) {

    if (command.status === "FAILED") {

        return {
            status: "FAILED",
            error:
                command.result?.error ||
                "El agente no pudo completar el paso"
        };

    }

    if (
        command.result?.status ===
        "BLOCKED"
    ) {

        return {
            status: "BLOCKED",
            error:
                command.result?.summary
                    ?.motivo ||
                "El preflight bloqueó el paso"
        };

    }

    if (
        command.result?.status ===
        "FAILED"
    ) {

        return {
            status: "FAILED",
            error:
                command.result?.error ||
                "El agente no pudo completar el paso"
        };

    }

    return {
        status: "COMPLETED",
        error: null
    };

}

async function buscarPasoPorComando(
    commandId,
    client = pool
) {

    const result =
        await client.query(
            `
            SELECT
                s.id AS step_id,
                s.step,
                s.status AS step_status,
                s.position,
                p.id AS preparation_id,
                p.server_id,
                p.agent_id,
                p.mode,
                p.warnings
            FROM server_preparation_steps s
            INNER JOIN server_preparations p
                ON p.id = s.preparation_id
            WHERE s.command_id = $1
            LIMIT 1
            FOR UPDATE OF s
            `,
            [commandId]
        );

    return result.rows[0] || null;

}

async function finalizarConFallo(
    client,
    row,
    outcome,
    command
) {

    const avisos =
        JSON.stringify(
            Array.isArray(
                command.result?.warnings
            )
                ? command.result.warnings
                : []
        );

    await client.query(
        `
        UPDATE server_preparation_steps
        SET
            status = $1,
            summary = $2,
            warnings = $3,
            requires_reboot = $4,
            error = $5,
            completed_at = CURRENT_TIMESTAMP
        WHERE id = $6
        `,
        [
            outcome.status,
            JSON.stringify(
                command.result?.summary ||
                null
            ),
            avisos,
            command.result?.requiresReboot === true,
            outcome.error,
            row.step_id
        ]
    );

    const preparacion =
        await client.query(
            `
            UPDATE server_preparations
            SET
                status = $1,
                warnings = $2,
                requires_reboot = requires_reboot OR $3,
                error = $4,
                completed_at = CURRENT_TIMESTAMP
            WHERE id = $5
            RETURNING *
            `,
            [
                outcome.status,
                avisos,
                command.result?.requiresReboot === true,
                outcome.error,
                row.preparation_id
            ]
        );

    const preparation =
        preparacion.rows[0];

    await createAuditLog(
        "PREPARATION_STEP_FINISHED",
        {
            serverId: row.server_id,
            agentId: row.agent_id,
            preparationId: row.preparation_id,
            step: row.step,
            status: outcome.status,
            error: outcome.error
        },
        client
    );

    await createAuditLog(
        "PREPARATION_FINISHED",
        {
            serverId: row.server_id,
            agentId: row.agent_id,
            preparationId: row.preparation_id,
            status: outcome.status,
            error: outcome.error,
            requiresReboot:
                preparation?.requires_reboot ===
                true
        },
        client
    );

}

async function continuarConSiguiente(
    client,
    row,
    command
) {

    const avisos =
        JSON.stringify(
            Array.isArray(
                command.result?.warnings
            )
                ? command.result.warnings
                : []
        );

    const requiereReinicio =
        command.result?.requiresReboot === true;

    await client.query(
        `
        UPDATE server_preparation_steps
        SET
            status = 'COMPLETED',
            summary = $1,
            warnings = $2,
            requires_reboot = $3,
            error = NULL,
            completed_at = CURRENT_TIMESTAMP
        WHERE id = $4
        `,
        [
            JSON.stringify(
                command.result?.summary ||
                null
            ),
            avisos,
            requiereReinicio,
            row.step_id
        ]
    );

    const siguiente =
        await client.query(
            `
            SELECT *
            FROM server_preparation_steps
            WHERE preparation_id = $1
            AND position > $2
            AND status = 'PENDING'
            ORDER BY position ASC
            LIMIT 1
            `,
            [
                row.preparation_id,
                row.position
            ]
        );

    const next =
        siguiente.rows[0] || null;

    await client.query(
        `
        UPDATE server_preparations
        SET
            warnings = $1,
            requires_reboot = requires_reboot OR $2
        WHERE id = $3
        `,
        [
            avisos,
            requiereReinicio,
            row.preparation_id
        ]
    );

    if (next) {

        await crearComandoPaso(
            client,
            {
                id: row.preparation_id,
                agent_id: row.agent_id
            },
            next
        );

    } else {

        await client.query(
            `
            UPDATE server_preparations
            SET
                status = 'COMPLETED',
                current_step = NULL,
                error = NULL,
                completed_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [row.preparation_id]
        );

    }

    await createAuditLog(
        "PREPARATION_STEP_FINISHED",
        {
            serverId: row.server_id,
            agentId: row.agent_id,
            preparationId: row.preparation_id,
            step: row.step,
            status: "COMPLETED",
            nextStep: next?.step || null
        },
        client
    );

    if (!next) {

        await createAuditLog(
            "PREPARATION_FINISHED",
            {
                serverId: row.server_id,
                agentId: row.agent_id,
                preparationId: row.preparation_id,
                status: "COMPLETED"
            },
            client
        );

    }

}

async function handleCommandCompletion(
    command
) {

    if (!command) {

        return {
            handled: false
        };

    }

    const client =
        await pool.connect();

    try {

        await client.query("BEGIN");

        const row =
            await buscarPasoPorComando(
                command.id,
                client
            );

        if (!row) {

            await client.query("ROLLBACK");

            return {
                handled: false
            };

        }

        if (
            TERMINAL_STEP_STATUSES.has(
                row.step_status
            )
        ) {

            await client.query("ROLLBACK");

            return {
                handled: false,
                reason: "terminal"
            };

        }

        const outcome =
            interpretarResultado(command);

        if (
            outcome.status ===
            "COMPLETED"
        ) {

            await continuarConSiguiente(
                client,
                row,
                command
            );

        } else {

            await finalizarConFallo(
                client,
                row,
                outcome,
                command
            );

        }

        await client.query("COMMIT");

        return {
            handled: true,
            status: outcome.status
        };

    } catch (error) {

        await client.query("ROLLBACK");
        throw error;

    } finally {

        client.release();

    }

}

/**
 * Un paso RUNNING sin respuesta agota el plazo y pasa a FAILED.
 * El comando se marca FAILED para que una respuesta tardia no
 * reviva el paso.
 */
async function resolveStalePreparations() {

    const client =
        await pool.connect();

    const vencidos = [];

    try {

        await client.query("BEGIN");

        const pasos =
            await client.query(
                `
                SELECT
                    s.id AS step_id,
                    s.step,
                    s.command_id,
                    p.id AS preparation_id,
                    p.server_id,
                    p.agent_id
                FROM server_preparation_steps s
                INNER JOIN server_preparations p
                    ON p.id = s.preparation_id
                WHERE s.status = 'RUNNING'
                AND p.status = 'RUNNING'
                AND s.started_at IS NOT NULL
                AND s.started_at <
                    CURRENT_TIMESTAMP -
                    ($1 * INTERVAL '1 millisecond')
                FOR UPDATE OF s SKIP LOCKED
                `,
                [PREPARATION_STEP_TIMEOUT_MS]
            );

        for (const paso of pasos.rows) {

            const mensaje =
                `El paso ${paso.step} no respondió en ${PREPARATION_STEP_TIMEOUT_MS} ms`;

            await client.query(
                `
                UPDATE server_preparation_steps
                SET
                    status = 'FAILED',
                    error = $1,
                    completed_at = CURRENT_TIMESTAMP
                WHERE id = $2
                `,
                [mensaje, paso.step_id]
            );

            if (paso.command_id) {

                await client.query(
                    `
                    UPDATE agent_commands
                    SET
                        status = 'FAILED',
                        result = $1,
                        executed_at = CURRENT_TIMESTAMP
                    WHERE id = $2
                    AND status IN ('PENDING', 'IN_PROGRESS')
                    `,
                    [
                        { error: mensaje },
                        paso.command_id
                    ]
                );

            }

            await client.query(
                `
                UPDATE server_preparations
                SET
                    status = 'FAILED',
                    error = $1,
                    completed_at = CURRENT_TIMESTAMP
                WHERE id = $2
                AND status = 'RUNNING'
                `,
                [mensaje, paso.preparation_id]
            );

            await createAuditLog(
                "PREPARATION_STEP_TIMEOUT",
                {
                    serverId: paso.server_id,
                    agentId: paso.agent_id,
                    preparationId:
                        paso.preparation_id,
                    step: paso.step,
                    error: mensaje
                },
                client
            );

            vencidos.push(paso);

        }

        await client.query("COMMIT");

    } catch (error) {

        await client.query("ROLLBACK");
        throw error;

    } finally {

        client.release();

    }

    return {
        timedOut: vencidos.length
    };

}

module.exports = {
    STEPS,
    MODES,
    ONLINE_WINDOW_MS,
    compareVersions,
    isAgentVersionSupported,
    getPreparationState,
    startPreparation,
    retryPreparationStep,
    handleCommandCompletion,
    resolveStalePreparations
};
