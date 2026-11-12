const fs = require("fs");
const path = require("path");

const pool = require("../config/db");

const {
    AGENT_RELEASES_DIR,
    AGENT_UPDATE_TIMEOUT_MS
} = require("../config/env");

const {
    createAuditLog
} = require("./audit.service");

const VERSION_PATTERN =
    /^\d+\.\d+\.\d+$/;

const RELEASE_FILE_PATTERN =
    /^serverhub-agent-\d+\.\d+\.\d+\.tar\.gz$/;

const SHA256_PATTERN =
    /^[a-f0-9]{64}$/;

const ONLINE_WINDOW_MS =
    2 * 60 * 1000;

function httpError(
    statusCode,
    message
) {

    const error =
        new Error(message);

    error.statusCode = statusCode;

    return error;

}

function compareVersions(
    a,
    b
) {

    const partesA =
        String(a).split(".").map(Number);

    const partesB =
        String(b).split(".").map(Number);

    const largo =
        Math.max(
            partesA.length,
            partesB.length
        );

    for (let i = 0; i < largo; i += 1) {

        const valorA = partesA[i] || 0;
        const valorB = partesB[i] || 0;

        if (valorA !== valorB) {
            return valorA > valorB ? 1 : -1;
        }

    }

    return 0;

}

function manifestPath() {

    return path.join(
        AGENT_RELEASES_DIR,
        "manifest.json"
    );

}

/**
 * El manifiesto lo escribe el script de publicacion. Si no
 * existe, aun no se ha publicado ninguna version: no es un
 * error del servidor.
 */
function readManifest() {

    try {

        const crudo =
            fs.readFileSync(
                manifestPath(),
                "utf8"
            );

        const manifiesto =
            JSON.parse(crudo);

        if (
            !manifiesto ||
            typeof manifiesto !== "object" ||
            !manifiesto.versions ||
            typeof manifiesto.versions !== "object"
        ) {

            throw httpError(
                503,
                "Manifiesto de versiones inválido"
            );

        }

        return manifiesto;

    } catch (error) {

        if (error.code === "ENOENT") {
            return null;
        }

        if (error.statusCode) {
            throw error;
        }

        throw httpError(
            503,
            "Manifiesto de versiones inválido"
        );

    }

}

function normalizarRelease(
    version,
    release
) {

    if (
        !VERSION_PATTERN.test(version) ||
        !release ||
        typeof release.file !== "string" ||
        !RELEASE_FILE_PATTERN.test(release.file) ||
        typeof release.sha256 !== "string" ||
        !SHA256_PATTERN.test(release.sha256) ||
        typeof release.signature !== "string" ||
        release.signature.trim() === ""
    ) {

        return null;

    }

    return {
        version,
        file: release.file,
        sha256: release.sha256,
        signature: release.signature,
        publishedAt:
            release.publishedAt || null
    };

}

function getRelease(
    version
) {

    const manifiesto =
        readManifest();

    if (!manifiesto) {
        return null;
    }

    return normalizarRelease(
        version,
        manifiesto.versions[version]
    );

}

function listReleases() {

    const manifiesto =
        readManifest();

    if (!manifiesto) {
        return [];
    }

    return Object.keys(
        manifiesto.versions
    )
        .map(version =>
            normalizarRelease(
                version,
                manifiesto.versions[version]
            )
        )
        .filter(Boolean)
        .sort(
            (a, b) =>
                compareVersions(
                    b.version,
                    a.version
                )
        );

}

/**
 * Solo se sirven nombres con el formato exacto. El regex ya
 * descarta rutas, pero se resuelve igualmente para no depender
 * de que el regex siga siendo estricto en el futuro.
 */
function resolveReleaseFile(
    file
) {

    if (!RELEASE_FILE_PATTERN.test(file)) {
        return null;
    }

    const completo =
        path.resolve(
            AGENT_RELEASES_DIR,
            file
        );

    if (
        path.dirname(completo) !==
        path.resolve(AGENT_RELEASES_DIR)
    ) {

        return null;

    }

    try {

        fs.accessSync(
            completo,
            fs.constants.R_OK
        );

    } catch {

        return null;

    }

    return completo;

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

function estaOnline(
    agent
) {

    if (!agent.last_seen) {
        return false;
    }

    return (
        Date.now() -
        new Date(agent.last_seen).getTime()
    ) <= ONLINE_WINDOW_MS;

}

async function getLatestAttempt(
    agentId
) {

    const result =
        await pool.query(
            `
            SELECT *
            FROM agent_updates
            WHERE agent_id = $1
            ORDER BY created_at DESC, id DESC
            LIMIT 1
            `,
            [agentId]
        );

    return result.rows[0] || null;

}

async function getUpdateState(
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

    const releases =
        listReleases();

    const latestAttempt =
        await getLatestAttempt(agent.id);

    const masReciente =
        releases[0] || null;

    const rollbackTarget =
        latestAttempt &&
        compareVersions(
            latestAttempt.from_version,
            agent.version
        ) < 0 &&
        releases.some(
            release =>
                release.version ===
                latestAttempt.from_version
        )
            ? latestAttempt.from_version
            : null;

    return {
        agentId: agent.id,
        currentVersion: agent.version,
        online: estaOnline(agent),
        availableVersion:
            masReciente?.version || null,
        canUpdate:
            !!masReciente &&
            compareVersions(
                masReciente.version,
                agent.version
            ) > 0,
        canRollback: !!rollbackTarget,
        rollbackTarget,
        releases: releases.map(
            release => release.version
        ),
        latestAttempt,
        timeoutMs:
            AGENT_UPDATE_TIMEOUT_MS
    };

}

async function requestUpdate(
    userId,
    serverId,
    {
        version,
        rollback = false
    } = {}
) {

    if (!VERSION_PATTERN.test(version || "")) {

        throw httpError(
            400,
            "Versión no válida"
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

    const release =
        getRelease(version);

    if (!release) {

        throw httpError(
            404,
            "Esa versión no está publicada"
        );

    }

    const comparacion =
        compareVersions(
            version,
            agent.version
        );

    if (rollback) {

        if (comparacion >= 0) {

            throw httpError(
                400,
                "La reversión exige una versión anterior"
            );

        }

    } else if (comparacion <= 0) {

        throw httpError(
            400,
            "La versión nueva debe ser mayor que la actual"
        );

    }

    const activo =
        await pool.query(
            `
            SELECT id
            FROM agent_updates
            WHERE agent_id = $1
            AND status IN ('PENDING', 'INSTALLING')
            LIMIT 1
            `,
            [agent.id]
        );

    if (activo.rows.length > 0) {

        throw httpError(
            409,
            "Ya hay una actualización en curso"
        );

    }

    const intento =
        await pool.query(
            `
            INSERT INTO agent_updates
            (
                agent_id,
                requested_by,
                from_version,
                to_version
            )
            VALUES ($1, $2, $3, $4)
            RETURNING *
            `,
            [
                agent.id,
                userId,
                agent.version,
                version
            ]
        );

    const attempt =
        intento.rows[0];

    try {

        const comando =
            await pool.query(
                `
                INSERT INTO agent_commands
                (
                    agent_id,
                    command_type,
                    payload
                )
                VALUES ($1, 'UPDATE_AGENT', $2)
                RETURNING *
                `,
                [
                    agent.id,
                    {
                        attemptId: attempt.id,
                        version,
                        path:
                            `/api/agent/releases/${release.file}`,
                        sha256:
                            release.sha256,
                        signature:
                            release.signature,
                        rollback:
                            !!rollback
                    }
                ]
            );

        const command =
            comando.rows[0];

        await pool.query(
            `
            UPDATE agent_updates
            SET command_id = $1
            WHERE id = $2
            `,
            [command.id, attempt.id]
        );

        await createAuditLog(
            "AGENT_UPDATE_REQUESTED",
            {
                agentId: agent.id,
                serverId: Number(serverId),
                fromVersion:
                    agent.version,
                toVersion: version,
                rollback: !!rollback,
                commandId: command.id
            }
        );

        return {
            attempt: {
                ...attempt,
                command_id: command.id
            },
            command,
            currentVersion:
                agent.version
        };

    } catch (error) {

        await pool.query(
            `
            UPDATE agent_updates
            SET
                status = 'FAILED',
                error = $1,
                completed_at = CURRENT_TIMESTAMP
            WHERE id = $2
            `,
            [error.message, attempt.id]
        );

        throw error;

    }

}

/**
 * El agente reporta la fase INSTALLING justo antes de
 * reiniciarse. A partir de aqui corre el plazo de 60 s; si la
 * version nueva no aparece en agents.version, el intento falla.
 */
async function markUpdateStarted(
    commandId,
    result,
    commandStatus
) {

    if (commandStatus === "FAILED") {

        await pool.query(
            `
            UPDATE agent_updates
            SET
                status = 'FAILED',
                error = $1,
                completed_at = CURRENT_TIMESTAMP
            WHERE command_id = $2
            AND status = 'PENDING'
            `,
            [
                result?.error ||
                    "El agente no pudo instalar la actualización",
                commandId
            ]
        );

        return;

    }

    if (
        result?.phase !== "INSTALLING" &&
        result?.phase !== "INSTALLED"
    ) {

        return;

    }

    await pool.query(
        `
        UPDATE agent_updates
        SET
            status = 'INSTALLING',
            started_at = COALESCE(
                started_at,
                CURRENT_TIMESTAMP
            )
        WHERE command_id = $1
        AND status = 'PENDING'
        `,
        [commandId]
    );

}

async function auditar(
    eventType,
    attempt,
    extra = {}
) {

    await createAuditLog(
        eventType,
        {
            agentId: attempt.agent_id,
            fromVersion:
                attempt.from_version,
            toVersion:
                attempt.to_version,
            ...extra
        }
    );

}

async function resolveUpdateAttempts() {

    const resumen = {
        succeeded: 0,
        rolledBack: 0,
        failed: 0
    };

    const fallidos =
        await pool.query(
            `
            UPDATE agent_updates u
            SET
                status = 'FAILED',
                error = COALESCE(
                    c.result->>'error',
                    'El agente no pudo instalar la actualización'
                ),
                completed_at = CURRENT_TIMESTAMP
            FROM agent_commands c
            WHERE c.id = u.command_id
            AND u.status = 'PENDING'
            AND c.status = 'FAILED'
            RETURNING u.*
            `
        );

    for (const attempt of fallidos.rows) {

        resumen.failed += 1;

        await auditar(
            "AGENT_UPDATE_FINISHED",
            attempt,
            {
                status: "FAILED",
                error: attempt.error
            }
        );

    }

    const exitosos =
        await pool.query(
            `
            UPDATE agent_updates u
            SET
                status = 'SUCCESS',
                error = NULL,
                completed_at = CURRENT_TIMESTAMP
            FROM agents a
            WHERE a.id = u.agent_id
            AND u.status IN ('PENDING', 'INSTALLING')
            AND a.version = u.to_version
            RETURNING u.*
            `
        );

    for (const attempt of exitosos.rows) {

        resumen.succeeded += 1;

        await auditar(
            "AGENT_UPDATE_FINISHED",
            attempt,
            { status: "SUCCESS" }
        );

    }

    const vencidos =
        await pool.query(
            `
            UPDATE agent_updates u
            SET
                status = CASE
                    WHEN a.version = u.from_version
                        THEN 'ROLLED_BACK'
                    ELSE 'FAILED'
                END,
                error = $1,
                completed_at = CURRENT_TIMESTAMP
            FROM agents a
            WHERE a.id = u.agent_id
            AND u.status = 'INSTALLING'
            AND u.started_at IS NOT NULL
            AND u.started_at <
                CURRENT_TIMESTAMP -
                ($2 * INTERVAL '1 millisecond')
            RETURNING u.*
            `,
            [
                "No llegó la versión nueva a tiempo",
                AGENT_UPDATE_TIMEOUT_MS
            ]
        );

    for (const attempt of vencidos.rows) {

        if (
            attempt.status ===
            "ROLLED_BACK"
        ) {

            resumen.rolledBack += 1;

        } else {

            resumen.failed += 1;

        }

        await auditar(
            "AGENT_UPDATE_FINISHED",
            attempt,
            {
                status: attempt.status,
                error: attempt.error
            }
        );

    }

    return resumen;

}

module.exports = {
    compareVersions,
    readManifest,
    getRelease,
    listReleases,
    resolveReleaseFile,
    getUpdateState,
    requestUpdate,
    markUpdateStarted,
    resolveUpdateAttempts,
    RELEASE_FILE_PATTERN
};
