const pool = require("../config/db");

const bcrypt = require("bcrypt");

const {
    createAuditLog
} = require("./audit.service");

/**
 * Valida un umbral. Devuelve null cuando no se envia, para que
 * el UPDATE conserve el valor actual con COALESCE.
 */
function parseThreshold(value) {

    if (value === undefined || value === null || value === "") {

        return null;

    }

    const threshold = Number(value);

    if (
        !Number.isInteger(threshold) ||
        threshold < 1 ||
        threshold > 100
    ) {

        const error = new Error(
            "Los umbrales deben ser enteros entre 1 y 100"
        );

        error.statusCode = 400;

        throw error;

    }

    return threshold;

}

async function createServer(userId, data) {

    const {
        name,
        description,
        adminPassword
    } = data;

    const cpuThreshold = parseThreshold(data.cpuThreshold) ?? 90;
    const ramThreshold = parseThreshold(data.ramThreshold) ?? 90;
    const diskThreshold = parseThreshold(data.diskThreshold) ?? 90;

    if (!name) {
        throw new Error(
            "El nombre del servidor es obligatorio"
        );
    }

    if (!adminPassword) {
        throw new Error(
            "La clave administrativa es obligatoria"
        );
    }

    const passwordHash =
        await bcrypt.hash(
            adminPassword,
            12
        );

    const result = await pool.query(
        `
        INSERT INTO servers
        (
            user_id,
            name,
            description,
            admin_password_hash,
            cpu_threshold,
            ram_threshold,
            disk_threshold
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
        `,
        [
            userId,
            name,
            description,
            passwordHash,
            cpuThreshold,
            ramThreshold,
            diskThreshold
        ]
    );

    await createAuditLog(
        "SERVER_CREATED",
        {
            serverId:
                result.rows[0].id,

            userId,

            name,

            description
        }
    );

    const {
        admin_password_hash,
        ...safeServer
    } = result.rows[0];

    return safeServer;

}
const SERVERS_LIMIT_DEFAULT = 50;

const SERVERS_LIMIT_MAX = 100;

function serverPageOptions(
    options = {}
) {

    const requestedPage =
        Number(options.page);

    const requestedLimit =
        Number(options.limit);

    const page =
        Number.isInteger(requestedPage) &&
        requestedPage > 0
            ? requestedPage
            : 1;

    let limit =
        Number.isInteger(requestedLimit) &&
        requestedLimit > 0
            ? requestedLimit
            : SERVERS_LIMIT_DEFAULT;

    if (limit > SERVERS_LIMIT_MAX) {
        limit = SERVERS_LIMIT_MAX;
    }

    return {
        page,
        limit
    };

}

async function getServers(
    userId,
    options = {}
) {

    const {
        page,
        limit
    } = serverPageOptions(options);

    const offset =
        (page - 1) * limit;

    const totalResult = await pool.query(
        `
        SELECT COUNT(*)::int AS total
        FROM servers
        WHERE user_id = $1
        `,
        [userId]
    );

    const result = await pool.query(
        `
        SELECT
            s.id,
            s.user_id,
            s.name,
            s.description,
            s.status,
            s.created_at,
            s.updated_at,
            s.cpu_threshold,
            s.ram_threshold,
            s.disk_threshold,
            a.last_seen,
            EXISTS (
                SELECT 1
                FROM maintenance_windows mw
                WHERE mw.server_id = s.id
                AND CURRENT_TIMESTAMP
                    BETWEEN mw.starts_at AND mw.ends_at
            ) AS maintenance_active
        FROM servers s
        LEFT JOIN agents a
            ON a.server_id = s.id
        WHERE s.user_id = $1
        ORDER BY s.id ASC
        LIMIT $2
        OFFSET $3
        `,
        [
            userId,
            limit,
            offset
        ]
    );

    const servers = result.rows.map(server => {

        let connectionStatus = "offline";

        if (server.last_seen) {

            const diff =
                Date.now() -
                new Date(server.last_seen).getTime();

            const twoMinutes = 2 * 60 * 1000;

            if (diff <= twoMinutes) {
                connectionStatus = "online";
            }

        }

        return {
            ...server,
            connectionStatus,
            maintenanceActive: server.maintenance_active
        };

    });

    return {
        servers,
        total:
            totalResult.rows[0].total,
        page,
        limit
    };

}

async function getServerById(
    userId,
    serverId
) {

    const result = await pool.query(
        `
        SELECT
            id,
            user_id,
            name,
            description,
            status,
            cpu_threshold,
            ram_threshold,
            disk_threshold,
            created_at,
            updated_at
        FROM servers
        WHERE id = $1
        AND user_id = $2
        `,
        [
            serverId,
            userId
        ]
    );

    return result.rows[0];

}


async function updateServer(userId, serverId, data) {

    const { name, description, status } = data;

    const cpuThreshold = parseThreshold(data.cpuThreshold);
    const ramThreshold = parseThreshold(data.ramThreshold);
    const diskThreshold = parseThreshold(data.diskThreshold);

    const result = await pool.query(
        `
        UPDATE servers
        SET
            name = $1,
            description = $2,
            status = $3,
            cpu_threshold = COALESCE($4, cpu_threshold),
            ram_threshold = COALESCE($5, ram_threshold),
            disk_threshold = COALESCE($6, disk_threshold),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $7
        AND user_id = $8
        RETURNING *
        `,
        [
            name,
            description,
            status,
            cpuThreshold,
            ramThreshold,
            diskThreshold,
            serverId,
            userId
        ]
    );

    return result.rows[0];
}

async function deleteServer(
    userId,
    serverId
) {

    const client = await pool.connect();

    try {

        await client.query("BEGIN");

        const serverResult =
            await client.query(
                `
                SELECT *
                FROM servers
                WHERE id = $1
                AND user_id = $2
                `,
                [
                    serverId,
                    userId
                ]
            );

        const server =
            serverResult.rows[0];

        if (!server) {

            throw new Error(
                "Servidor no encontrado"
            );

        }

        await client.query(
            `
            DELETE FROM agents
            WHERE server_id = $1
            `,
            [serverId]
        );

        await client.query(
            `
            DELETE FROM servers
            WHERE id = $1
            AND user_id = $2
            `,
            [
                serverId,
                userId
            ]
        );

        await createAuditLog(
            "SERVER_DELETED",
            {
                serverId,
                userId,
                name: server.name
            },
            client
        );

        await client.query("COMMIT");

        return server;

    } catch (error) {

        await client.query("ROLLBACK");

        throw error;

    } finally {

        client.release();

    }
}

async function getServerMetrics(userId, serverId) {

    const serverResult = await pool.query(
        `
        SELECT id
        FROM servers
        WHERE id = $1
        AND user_id = $2
        `,
        [serverId, userId]
    );

    const server = serverResult.rows[0];

    if (!server) {
        throw new Error("Servidor no encontrado");
    }

    const metricsResult = await pool.query(
        `
        SELECT
            cpu_usage,
            ram_usage,
            disk_usage,
            created_at
        FROM server_metrics
        WHERE agent_id IN (
            SELECT id
            FROM agents
            WHERE server_id = $1
        )
        ORDER BY created_at DESC
        LIMIT 100
        `,
        [serverId]
    );

    return metricsResult.rows;
}

async function getLatestMetrics(userId, serverId) {

    const serverResult = await pool.query(
        `
        SELECT
            s.id,
            s.name,
            a.id AS agent_id,
            a.last_seen
        FROM servers s
        LEFT JOIN agents a
            ON a.server_id = s.id
        WHERE s.id = $1
        AND s.user_id = $2
        `,
        [serverId, userId]
    );

    const server = serverResult.rows[0];

    if (!server) {
        throw new Error("Servidor no encontrado");
    }

    const metricsResult = await pool.query(
        `
        SELECT
            cpu_usage,
            ram_usage,
            disk_usage,
            created_at
        FROM server_metrics
        WHERE agent_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [server.agent_id]
    );

    const metrics = metricsResult.rows[0];

    let connectionStatus = "offline";

    if (server.last_seen) {

        const diff =
            Date.now() -
            new Date(server.last_seen).getTime();

        const twoMinutes = 2 * 60 * 1000;

        if (diff <= twoMinutes) {
            connectionStatus = "online";
        }

    }

    return {
        serverId: server.id,
        serverName: server.name,
        connectionStatus,
        metrics: metrics || null
    };
}

async function getServerAgent(userId, serverId) {

    const result = await pool.query(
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

    const agent = result.rows[0];

    if (!agent) {
        throw new Error(
            "Agente no encontrado"
        );
    }

    let connectionStatus = "offline";

    if (agent.last_seen) {

        const diff =
            Date.now() -
            new Date(agent.last_seen).getTime();

        if (diff <= 120000) {
            connectionStatus = "online";
        }
    }

    return {
        ...agent,
        connectionStatus
    };
}

async function verifyServerPassword(
    userId,
    serverId,
    password
) {

    const result = await pool.query(
        `
        SELECT
            admin_password_hash
        FROM servers
        WHERE id = $1
        AND user_id = $2
        `,
        [
            serverId,
            userId
        ]
    );

    const server =
        result.rows[0];

    if (!server) {

        throw new Error(
            "Servidor no encontrado"
        );

    }

    const valid =
        await bcrypt.compare(
            password,
            server.admin_password_hash
        );

    return valid;

}

/**
 * Encola un DECOMMISSION para el agente del servidor. El agente
 * lo ejecutará en su siguiente sondeo y borrará sus credenciales.
 * No se elimina nada aquí: la baja del servidor sigue siendo una
 * acción aparte y el comando debe poder entregarse antes.
 */
async function requestAgentDecommission(
    userId,
    serverId
) {

    const result = await pool.query(
        `
        INSERT INTO agent_commands
        (
            agent_id,
            command_type,
            payload
        )
        SELECT
            a.id,
            'DECOMMISSION',
            '{}'::jsonb
        FROM agents a
        INNER JOIN servers s
            ON s.id = a.server_id
        WHERE s.id = $1
        AND s.user_id = $2
        RETURNING *
        `,
        [
            serverId,
            userId
        ]
    );

    const command = result.rows[0];

    if (!command) {

        const error = new Error(
            "Agente no encontrado"
        );

        error.statusCode = 404;
        throw error;

    }

    await createAuditLog(
        "AGENT_DECOMMISSION_REQUESTED",
        {
            serverId,
            userId,
            agentId: command.agent_id
        }
    );

    return command;

}

module.exports = {
    createServer,
    getServers,
    getServerById,
    updateServer,
    deleteServer,
    getServerMetrics,
    getLatestMetrics,
    getServerAgent,
    verifyServerPassword,
    requestAgentDecommission
};
