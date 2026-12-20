const crypto = require("crypto");
const pool = require("../config/db");
const commandService =
    require("./command.service");
const {
    createTransfer
} = require("./file-transfer.service");
const {
    encryptValue,
    decryptValue
} = require("../utils/application-secret.util");
const {
    compareVersions
} = require("../utils/preparation-recipe.util");

const MIN_AGENT_VERSION = "1.2.0";
const SUPPORTED_VERSIONS =
    new Set(["16", "17"]);
const MEMORY_LIMITS =
    new Set(["256m", "512m", "1g", "2g"]);
const ONLINE_WINDOW_MS =
    2 * 60 * 1000;

function httpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function validateName(value) {
    if (
        typeof value !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/.test(
            value.trim()
        )
    ) {
        throw httpError(
            400,
            "El nombre debe tener entre 1 y 80 caracteres y no incluir caracteres de control"
        );
    }
    return value.trim();
}

function assertAgentVersion(agent) {
    const comparison =
        compareVersions(
            agent.version || "0",
            MIN_AGENT_VERSION
        );
    if (comparison === null || comparison < 0) {
        throw httpError(
            409,
            `Actualiza el agente a la versión ${MIN_AGENT_VERSION} o superior para gestionar bases de datos`
        );
    }
}

async function getOwnedAgent(userId, serverId) {
    const result = await pool.query(
        `
        SELECT a.id, a.version, a.last_seen
        FROM agents a
        INNER JOIN servers s ON s.id = a.server_id
        WHERE s.id = $1 AND s.user_id = $2
        `,
        [serverId, userId]
    );
    const agent = result.rows[0];
    if (!agent) {
        throw httpError(404, "Agente no encontrado");
    }
    if (
        !agent.last_seen ||
        Date.now() - new Date(agent.last_seen).getTime() >
            ONLINE_WINDOW_MS
    ) {
        throw httpError(409, "El agente está offline");
    }
    assertAgentVersion(agent);
    return agent;
}

async function getOwnedDatabase(
    userId,
    serverId,
    databaseId
) {
    const result = await pool.query(
        `
        SELECT db.*
        FROM managed_databases db
        INNER JOIN servers s ON s.id = db.server_id
        WHERE db.id = $1
          AND db.server_id = $2
          AND s.user_id = $3
        `,
        [databaseId, serverId, userId]
    );
    if (!result.rows[0]) {
        throw httpError(404, "Base de datos no encontrada");
    }
    return result.rows[0];
}

async function assertNoOperationInFlight(databaseId) {
    const result = await pool.query(
        `
        SELECT id
        FROM agent_commands
        WHERE command_type LIKE 'DB_%'
          AND status IN ('PENDING', 'IN_PROGRESS')
          AND payload->>'databaseId' = $1::text
        LIMIT 1
        `,
        [databaseId]
    );
    if (result.rows[0]) {
        throw httpError(
            409,
            "La base de datos ya tiene una operación en curso"
        );
    }
}

function publicDatabase(database) {
    const {
        encrypted_password,
        password_iv,
        password_auth_tag,
        ...safeDatabase
    } = database;
    return safeDatabase;
}

function connectionString(database, password) {
    return `postgresql://${database.database_user}:${encodeURIComponent(password)}@db-${database.id}:5432/${database.database_name}`;
}

function databasePayload(database) {
    return {
        databaseId: database.id,
        databaseName: database.database_name,
        databaseUser: database.database_user,
        containerName: database.container_name,
        networkName: database.network_name,
        volumeName: database.volume_name,
        version: database.version,
        memoryLimit: database.memory_limit
    };
}

async function createDatabase(
    userId,
    serverId,
    input = {}
) {
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {
        throw httpError(400, "Los datos de la base de datos no son válidos");
    }
    const agent =
        await getOwnedAgent(userId, serverId);
    const name = validateName(input.name);
    const version =
        String(input.version || "17");
    const memoryLimit =
        String(input.memoryLimit || "512m").toLowerCase();

    if (!SUPPORTED_VERSIONS.has(version)) {
        throw httpError(
            400,
            "La versión seleccionada de PostgreSQL no está admitida"
        );
    }
    if (!MEMORY_LIMITS.has(memoryLimit)) {
        throw httpError(
            400,
            "El límite de memoria debe ser 256m, 512m, 1g o 2g"
        );
    }

    const password =
        crypto.randomBytes(32).toString("base64url");
    const encrypted =
        encryptValue(password);
    const pendingSuffix =
        crypto.randomBytes(6).toString("hex");
    const client = await pool.connect();
    let database;

    try {
        await client.query("BEGIN");
        const inserted = await client.query(
            `
            INSERT INTO managed_databases
            (
                server_id, agent_id, name, version,
                database_name, database_user,
                encrypted_password, password_iv,
                password_auth_tag, memory_limit,
                container_name, network_name, volume_name,
                status, created_by
            )
            VALUES
            (
                $1, $2, $3, $4,
                $10, $11,
                $5, $6, $7, $8,
                $12, $12, $12,
                'PROVISIONING', $9
            )
            RETURNING *
            `,
            [
                serverId,
                agent.id,
                name,
                version,
                encrypted.encryptedValue,
                encrypted.iv,
                encrypted.authTag,
                memoryLimit,
                userId,
                `pending_${pendingSuffix}`,
                `serverhub-db-pending-${pendingSuffix}`,
                `serverhub-db-pending-${pendingSuffix}`
            ]
        );
        database = inserted.rows[0];
        const resourceName = `serverhub-db-${database.id}`;
        const databaseName = `serverhub_${database.id}`;
        const databaseUser = `shdb_${database.id}`;
        const updated = await client.query(
            `
            UPDATE managed_databases
            SET database_name = $2,
                database_user = $3,
                container_name = $4,
                network_name = $4,
                volume_name = $4
            WHERE id = $1
            RETURNING *
            `,
            [
                database.id,
                databaseName,
                databaseUser,
                resourceName
            ]
        );
        database = updated.rows[0];
        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        if (error.code === "23505") {
            throw httpError(
                409,
                "Ya existe una base de datos con ese nombre en este servidor"
            );
        }
        throw error;
    } finally {
        client.release();
    }

    try {
        const command = await commandService.createCommand(
            agent.id,
            "DB_CREATE",
            databasePayload(database)
        );
        return {
            database: publicDatabase(database),
            commandId: command.id,
            status: "PROVISIONING",
            connectionString:
                connectionString(database, password),
            password
        };
    } catch (error) {
        await pool.query(
            `
            UPDATE managed_databases
            SET status = 'FAILED',
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [database.id]
        );
        throw error;
    }
}

async function listDatabases(userId, serverId) {
    const result = await pool.query(
        `
        SELECT db.id, db.server_id, db.name, db.engine,
               db.version, db.database_name, db.database_user,
               db.memory_limit, db.container_name,
               db.network_name, db.volume_name, db.status,
               db.created_at, db.updated_at,
               COUNT(DISTINCT access.application_id)::int
                   AS connected_applications,
               COUNT(DISTINCT backup.id)::int
                   AS backup_count
        FROM managed_databases db
        INNER JOIN servers s ON s.id = db.server_id
        LEFT JOIN managed_database_app_access access
            ON access.managed_database_id = db.id
           AND access.status <> 'DISCONNECTING'
        LEFT JOIN managed_database_backups backup
            ON backup.managed_database_id = db.id
           AND backup.status = 'COMPLETED'
        WHERE db.server_id = $1 AND s.user_id = $2
        GROUP BY db.id
        ORDER BY db.created_at DESC
        `,
        [serverId, userId]
    );
    return result.rows;
}

async function sendAction(
    userId,
    serverId,
    databaseId,
    action
) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(
            userId,
            serverId,
            databaseId
        );
    const commands = {
        START: "DB_START",
        STOP: "DB_STOP",
        RESTART: "DB_RESTART"
    };
    const commandType = commands[action];
    if (!commandType) {
        throw httpError(400, "Acción de base de datos no válida");
    }
    if (["PROVISIONING", "DELETING"].includes(database.status)) {
        throw httpError(
            409,
            "La base de datos ya tiene una operación en curso"
        );
    }
    await assertNoOperationInFlight(database.id);
    if (
        (action === "START" && database.status !== "STOPPED") ||
        (
            ["STOP", "RESTART"].includes(action) &&
            database.status !== "RUNNING"
        )
    ) {
        throw httpError(
            409,
            `No se puede ejecutar ${action.toLowerCase()} desde el estado ${database.status}`
        );
    }
    const command = await commandService.createCommand(
        agent.id,
        commandType,
        databasePayload(database)
    );
    const status = {
        START: "PROVISIONING",
        STOP: "STOPPING",
        RESTART: "PROVISIONING"
    }[action];
    await pool.query(
        `UPDATE managed_databases
         SET status = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [database.id, status]
    );
    return {
        databaseId: database.id,
        commandId: command.id,
        status
    };
}

async function retryCreate(userId, serverId, databaseId) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(userId, serverId, databaseId);
    await assertNoOperationInFlight(database.id);
    if (database.status !== "FAILED") {
        throw httpError(
            409,
            "Solo se puede reintentar una base de datos fallida"
        );
    }
    const command = await commandService.createCommand(
        agent.id,
        "DB_CREATE",
        databasePayload(database)
    );
    await pool.query(
        `UPDATE managed_databases
         SET status = 'PROVISIONING', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [database.id]
    );
    return {
        databaseId: database.id,
        commandId: command.id,
        status: "PROVISIONING"
    };
}

async function removeDatabase(
    userId,
    serverId,
    databaseId,
    confirmation
) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(userId, serverId, databaseId);
    await assertNoOperationInFlight(database.id);
    if (confirmation !== database.name) {
        throw httpError(
            400,
            "Escribe el nombre de la base de datos para confirmar su eliminación"
        );
    }
    const access = await pool.query(
        `
        SELECT 1
        FROM managed_database_app_access
        WHERE managed_database_id = $1
          AND status <> 'DISCONNECTING'
        LIMIT 1
        `,
        [database.id]
    );
    if (access.rows[0]) {
        throw httpError(
            409,
            "Desconecta las aplicaciones antes de eliminar esta base de datos"
        );
    }
    const command = await commandService.createCommand(
        agent.id,
        "DB_REMOVE",
        {
            ...databasePayload(database),
            confirmDelete: true
        }
    );
    await pool.query(
        `UPDATE managed_databases
         SET status = 'DELETING', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [database.id]
    );
    return {
        databaseId: database.id,
        commandId: command.id,
        status: "DELETING"
    };
}

async function createBackup(userId, serverId, databaseId) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(userId, serverId, databaseId);
    await assertNoOperationInFlight(database.id);
    if (database.status !== "RUNNING") {
        throw httpError(
            409,
            "La base debe estar activa para crear un backup"
        );
    }
    const inserted = await pool.query(
        `
        INSERT INTO managed_database_backups
        (managed_database_id, file_name, file_path, status)
        VALUES ($1, 'pending', 'pending', 'RUNNING')
        RETURNING id
        `,
        [database.id]
    );
    const backupId = inserted.rows[0].id;
    const fileName =
        `serverhub-${database.id}-backup-${backupId}.dump`;
    const filePath =
        `/var/lib/serverhub/databases/backups/instance-${database.id}/backup-${backupId}.dump`;
    try {
        await pool.query(
            `
            UPDATE managed_database_backups
            SET file_name = $2, file_path = $3
            WHERE id = $1
            `,
            [backupId, fileName, filePath]
        );
        const command = await commandService.createCommand(
            agent.id,
            "DB_BACKUP",
            {
                ...databasePayload(database),
                backupId
            }
        );
        return {
            databaseId: database.id,
            backupId,
            commandId: command.id,
            status: "RUNNING"
        };
    } catch (error) {
        await pool.query(
            `
            UPDATE managed_database_backups
            SET status = 'FAILED',
                error = $2,
                completed_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [backupId, error.message]
        );
        throw error;
    }
}

async function listBackups(userId, serverId, databaseId) {
    await getOwnedDatabase(userId, serverId, databaseId);
    const result = await pool.query(
        `
        SELECT id, managed_database_id, file_name,
               size_bytes, status, error, created_at,
               completed_at
        FROM managed_database_backups
        WHERE managed_database_id = $1
        ORDER BY created_at DESC
        `,
        [databaseId]
    );
    return result.rows;
}

async function listDatabaseApplications(
    userId,
    serverId,
    databaseId
) {
    await getOwnedDatabase(userId, serverId, databaseId);
    const result = await pool.query(
        `
        SELECT access.application_id, app.name,
               access.status, access.created_at,
               access.connected_at
        FROM managed_database_app_access access
        INNER JOIN applications app
            ON app.id = access.application_id
        WHERE access.managed_database_id = $1
        ORDER BY app.name
        `,
        [databaseId]
    );
    return result.rows;
}

async function createBackupDownload(
    userId,
    serverId,
    databaseId,
    backupId
) {
    await getOwnedDatabase(userId, serverId, databaseId);
    const result = await pool.query(
        `
        SELECT file_name, file_path
        FROM managed_database_backups
        WHERE id = $1
          AND managed_database_id = $2
          AND status = 'COMPLETED'
        `,
        [backupId, databaseId]
    );
    const backup = result.rows[0];
    if (!backup) {
        throw httpError(
            404,
            "Backup completado no encontrado"
        );
    }
    const transfer = await createTransfer(
        userId,
        serverId,
        "DOWNLOAD",
        backup.file_name,
        backup.file_path
    );
    return {
        transferId: transfer.transfer_id,
        downloadUrl:
            `/api/transfers/download/${transfer.transfer_id}`
    };
}

async function restoreBackup(
    userId,
    serverId,
    databaseId,
    backupId,
    confirmation
) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(userId, serverId, databaseId);
    await assertNoOperationInFlight(database.id);
    if (confirmation !== database.name) {
        throw httpError(
            400,
            "Escribe el nombre de la base de datos para confirmar la restauración"
        );
    }
    if (database.status !== "RUNNING") {
        throw httpError(
            409,
            "La base debe estar activa para restaurar un backup"
        );
    }
    const backup = await pool.query(
        `
        SELECT id
        FROM managed_database_backups
        WHERE id = $1
          AND managed_database_id = $2
          AND status = 'COMPLETED'
        `,
        [backupId, database.id]
    );
    if (!backup.rows[0]) {
        throw httpError(404, "Backup completado no encontrado");
    }
    const safetyBackup = await pool.query(
        `
        INSERT INTO managed_database_backups
        (managed_database_id, file_name, file_path, status)
        VALUES ($1, 'pending', 'pending', 'RUNNING')
        RETURNING id
        `,
        [database.id]
    );
    const safetyBackupId =
        safetyBackup.rows[0].id;
    const safetyFileName =
        `serverhub-${database.id}-backup-${safetyBackupId}.dump`;
    const safetyFilePath =
        `/var/lib/serverhub/databases/backups/instance-${database.id}/backup-${safetyBackupId}.dump`;
    await pool.query(
        `
        UPDATE managed_database_backups
        SET file_name = $2, file_path = $3
        WHERE id = $1
        `,
        [
            safetyBackupId,
            safetyFileName,
            safetyFilePath
        ]
    );
    let command;
    try {
        command = await commandService.createCommand(
            agent.id,
            "DB_RESTORE",
            {
                ...databasePayload(database),
                backupId,
                safetyBackupId,
                confirmRestore: true
            }
        );
    } catch (error) {
        await pool.query(
            `
            UPDATE managed_database_backups
            SET status = 'FAILED',
                error = $2,
                completed_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [safetyBackupId, error.message]
        );
        throw error;
    }
    await pool.query(
        `UPDATE managed_databases
         SET status = 'PROVISIONING', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [database.id]
    );
    return {
        databaseId: database.id,
        backupId,
        safetyBackupId,
        commandId: command.id,
        status: "PROVISIONING"
    };
}

async function connectApplication(
    userId,
    serverId,
    databaseId,
    applicationId
) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(userId, serverId, databaseId);
    await assertNoOperationInFlight(database.id);
    if (database.status !== "RUNNING") {
        throw httpError(
            409,
            "La base de datos debe estar activa para conectarla"
        );
    }
    const applicationResult = await pool.query(
        `
        SELECT app.id, app.agent_id, app.name,
               app.container_name, app.source_type,
               app.status
        FROM applications app
        INNER JOIN servers s ON s.id = app.server_id
        WHERE app.id = $1
          AND app.server_id = $2
          AND s.user_id = $3
        `,
        [applicationId, serverId, userId]
    );
    const application = applicationResult.rows[0];
    if (!application) {
        throw httpError(404, "Aplicación no encontrada");
    }
    if (application.agent_id !== agent.id) {
        throw httpError(
            409,
            "La aplicación y la base de datos deben estar en el mismo servidor"
        );
    }
    if (
        application.source_type === "COMPOSE" ||
        !application.container_name
    ) {
        throw httpError(
            400,
            "La conexión gestionada está disponible inicialmente para aplicaciones Docker no Compose"
        );
    }
    if (application.status !== "RUNNING") {
        throw httpError(
            409,
            "La aplicación debe estar activa para conectarla"
        );
    }
    const existing = await pool.query(
        `
        SELECT status
        FROM managed_database_app_access
        WHERE managed_database_id = $1
          AND application_id = $2
        `,
        [database.id, application.id]
    );
    if (existing.rows[0]) {
        throw httpError(
            409,
            existing.rows[0].status === "CONNECTED"
                ? "La aplicación ya está conectada"
                : "La conexión con la aplicación ya tiene una operación en curso"
        );
    }

    const password = decryptValue({
        encrypted_value: database.encrypted_password,
        iv: database.password_iv,
        auth_tag: database.password_auth_tag
    });
    const envKey =
        `SERVERHUB_DATABASE_URL_${database.id}`;
    const existingEnv = await pool.query(
        `
        SELECT 1
        FROM env_vars
        WHERE application_id = $1 AND key = $2
        `,
        [application.id, envKey]
    );
    if (existingEnv.rows[0]) {
        throw httpError(
            409,
            "La variable de conexión reservada ya existe; revisa la asociación antes de volver a conectar"
        );
    }
    const encryptedConnection =
        encryptValue(connectionString(database, password));
    const client = await pool.connect();
    let command;
    try {
        await client.query("BEGIN");
        await client.query(
            `
            INSERT INTO managed_database_app_access
            (managed_database_id, application_id, status)
            VALUES ($1, $2, 'CONNECTING')
            `,
            [database.id, application.id]
        );
        await client.query(
            `
            INSERT INTO env_vars
            (application_id, key, encrypted_value, iv, auth_tag)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (application_id, key)
            DO UPDATE SET encrypted_value = EXCLUDED.encrypted_value,
                          iv = EXCLUDED.iv,
                          auth_tag = EXCLUDED.auth_tag,
                          updated_at = CURRENT_TIMESTAMP
            `,
            [
                application.id,
                envKey,
                encryptedConnection.encryptedValue,
                encryptedConnection.iv,
                encryptedConnection.authTag
            ]
        );
        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

    try {
        command = await commandService.createCommand(
            agent.id,
            "DB_CONNECT_APPLICATION",
            {
                databaseId: database.id,
                applicationId: application.id,
                containerName: application.container_name,
                networkName: database.network_name
            }
        );
    } catch (error) {
        await pool.query(
            `DELETE FROM managed_database_app_access
             WHERE managed_database_id = $1 AND application_id = $2`,
            [database.id, application.id]
        );
        await pool.query(
            "DELETE FROM env_vars WHERE application_id = $1 AND key = $2",
            [application.id, envKey]
        );
        throw error;
    }
    return {
        databaseId: database.id,
        applicationId: application.id,
        commandId: command.id,
        envKey,
        redeployRequired: true
    };
}

async function disconnectApplication(
    userId,
    serverId,
    databaseId,
    applicationId
) {
    const agent =
        await getOwnedAgent(userId, serverId);
    const database =
        await getOwnedDatabase(userId, serverId, databaseId);
    await assertNoOperationInFlight(database.id);
    const access = await pool.query(
        `
        SELECT app.container_name
        FROM managed_database_app_access access
        INNER JOIN applications app
            ON app.id = access.application_id
        INNER JOIN servers s
            ON s.id = app.server_id
        WHERE access.managed_database_id = $1
          AND access.application_id = $2
          AND app.server_id = $3
          AND s.user_id = $4
          AND access.status = 'CONNECTED'
        `,
        [database.id, applicationId, serverId, userId]
    );
    if (!access.rows[0]) {
        throw httpError(
            404,
            "No se encontró una conexión activa con esa aplicación"
        );
    }
    const command = await commandService.createCommand(
        agent.id,
        "DB_DISCONNECT_APPLICATION",
        {
            databaseId: database.id,
            applicationId: Number(applicationId),
            containerName: access.rows[0].container_name,
            networkName: database.network_name
        }
    );
    await pool.query(
        `UPDATE managed_database_app_access
         SET status = 'DISCONNECTING'
         WHERE managed_database_id = $1 AND application_id = $2`,
        [database.id, applicationId]
    );
    return {
        databaseId: database.id,
        applicationId: Number(applicationId),
        commandId: command.id,
        status: "DISCONNECTING"
    };
}

async function handleCommandCompletion(command) {
    const payload = command.payload || {};
    const databaseId = payload.databaseId;
    if (!databaseId) {
        return;
    }
    const successful = command.status === "COMPLETED";
    switch (command.command_type) {
        case "DB_CREATE":
        case "DB_START":
        case "DB_RESTART":
            await pool.query(
                `UPDATE managed_databases
                 SET status = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [databaseId, successful ? "RUNNING" : "FAILED"]
            );
            break;
        case "DB_STOP":
            await pool.query(
                `UPDATE managed_databases
                 SET status = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [databaseId, successful ? "STOPPED" : "FAILED"]
            );
            break;
        case "DB_REMOVE":
            if (successful) {
                await pool.query(
                    "DELETE FROM managed_databases WHERE id = $1",
                    [databaseId]
                );
            } else {
                await pool.query(
                    `UPDATE managed_databases
                     SET status = 'FAILED', updated_at = CURRENT_TIMESTAMP
                     WHERE id = $1`,
                    [databaseId]
                );
            }
            break;
        case "DB_BACKUP":
            {
                const expectedPath =
                    `/var/lib/serverhub/databases/backups/instance-${databaseId}/backup-${payload.backupId}.dump`;
                const validResultPath =
                    command.result?.filePath === expectedPath;
            await pool.query(
                `
                UPDATE managed_database_backups
                SET status = $2,
                    file_name = COALESCE($3, file_name),
                    file_path = COALESCE($4, file_path),
                    size_bytes = $5,
                    error = $6,
                    completed_at = CURRENT_TIMESTAMP
                WHERE id = $1 AND managed_database_id = $7
                `,
                [
                    payload.backupId,
                    successful && validResultPath
                        ? "COMPLETED"
                        : "FAILED",
                    successful && validResultPath
                        ? `serverhub-${databaseId}-backup-${payload.backupId}.dump`
                        : null,
                    successful && validResultPath
                        ? expectedPath
                        : null,
                    successful && validResultPath
                        ? command.result?.sizeBytes
                        : null,
                    successful && validResultPath
                        ? null
                        : command.result?.error ||
                            "No se pudo crear o validar el archivo de backup",
                    databaseId
                ]
            );
            break;
            }
        case "DB_RESTORE":
            {
                const safetyBackupId =
                    payload.safetyBackupId;
                const safetyBackupResult =
                    command.result?.safetyBackup;
                const expectedPath =
                    `/var/lib/serverhub/databases/backups/instance-${databaseId}/backup-${safetyBackupId}.dump`;
                const backupSucceeded =
                    Number.isSafeInteger(
                        safetyBackupId
                    ) &&
                    safetyBackupResult?.filePath ===
                        expectedPath;
                if (Number.isSafeInteger(safetyBackupId)) {
                    await pool.query(
                        `
                        UPDATE managed_database_backups
                        SET status = $2,
                            size_bytes = $3,
                            error = $4,
                            completed_at = CURRENT_TIMESTAMP
                        WHERE id = $1
                          AND managed_database_id = $5
                        `,
                        [
                            safetyBackupId,
                            backupSucceeded
                                ? "COMPLETED"
                                : "FAILED",
                            backupSucceeded
                                ? safetyBackupResult.sizeBytes
                                : null,
                            backupSucceeded
                                ? null
                                : command.result?.error ||
                                    "No se pudo crear el backup previo a la restauración",
                            databaseId
                        ]
                    );
                }
            await pool.query(
                `UPDATE managed_databases
                 SET status = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [databaseId, successful ? "RUNNING" : "FAILED"]
            );
            break;
            }
        case "DB_CONNECT_APPLICATION":
            if (successful) {
                await pool.query(
                    `
                    UPDATE managed_database_app_access
                    SET status = 'CONNECTED',
                        connected_at = CURRENT_TIMESTAMP
                    WHERE managed_database_id = $1
                      AND application_id = $2
                    `,
                    [databaseId, payload.applicationId]
                );
            } else {
                await pool.query(
                    `
                    DELETE FROM managed_database_app_access
                    WHERE managed_database_id = $1
                      AND application_id = $2
                    `,
                    [databaseId, payload.applicationId]
                );
                await pool.query(
                    `DELETE FROM env_vars
                     WHERE application_id = $1
                       AND key = $2`,
                    [
                        payload.applicationId,
                        `SERVERHUB_DATABASE_URL_${databaseId}`
                    ]
                );
            }
            break;
        case "DB_DISCONNECT_APPLICATION":
            if (successful) {
                await pool.query(
                    `
                    DELETE FROM managed_database_app_access
                    WHERE managed_database_id = $1
                      AND application_id = $2
                    `,
                    [databaseId, payload.applicationId]
                );
                await pool.query(
                    `DELETE FROM env_vars
                     WHERE application_id = $1
                       AND key = $2`,
                    [
                        payload.applicationId,
                        `SERVERHUB_DATABASE_URL_${databaseId}`
                    ]
                );
            } else {
                await pool.query(
                    `
                    UPDATE managed_database_app_access
                    SET status = 'CONNECTED'
                    WHERE managed_database_id = $1
                      AND application_id = $2
                    `,
                    [databaseId, payload.applicationId]
                );
            }
            break;
        default:
            break;
    }
}

module.exports = {
    createDatabase,
    listDatabases,
    sendAction,
    retryCreate,
    removeDatabase,
    createBackup,
    listBackups,
    listDatabaseApplications,
    createBackupDownload,
    restoreBackup,
    connectApplication,
    disconnectApplication,
    handleCommandCompletion,
    MIN_AGENT_VERSION,
    SUPPORTED_VERSIONS,
    MEMORY_LIMITS
};
