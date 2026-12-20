const test = require("node:test");
const assert = require("node:assert/strict");
const pool = require("../../../src/config/db");
const commandService =
    require("../../../src/services/command.service");
const {
    encryptValue
} = require("../../../src/utils/application-secret.util");
const {
    createDatabase,
    handleCommandCompletion
} = require("../../../src/services/database.service");

test(
    "crea PostgreSQL con contraseña cifrada y no la guarda en la cola de comandos",
    async () => {
        const originalQuery = pool.query;
        const originalConnect = pool.connect;
        const originalCreateCommand =
            commandService.createCommand;
        const calls = [];
        let storedDatabase;
        let queuedPayload;

        pool.query = async (sql, values) => {
            calls.push({ sql, values });
            if (sql.includes("SELECT a.id, a.version")) {
                return {
                    rows: [{
                        id: 8,
                        version: "1.2.0",
                        last_seen: new Date()
                    }]
                };
            }
            return { rows: [] };
        };
        pool.connect = async () => ({
            query: async (sql, values) => {
                calls.push({ sql, values });
                if (sql.includes("INSERT INTO managed_databases")) {
                    storedDatabase = {
                        id: 23,
                        encrypted_password: values[4],
                        password_iv: values[5],
                        password_auth_tag: values[6]
                    };
                    return {
                        rows: [{
                            id: 23,
                            name: "test-db",
                            ...storedDatabase
                        }]
                    };
                }
                if (sql.includes("UPDATE managed_databases")) {
                    return {
                        rows: [{
                            id: 23,
                            name: "test-db",
                            server_id: 12,
                            agent_id: 8,
                            version: "17",
                            database_name: "serverhub_23",
                            database_user: "shdb_23",
                            memory_limit: "512m",
                            container_name: "serverhub-db-23",
                            network_name: "serverhub-db-23",
                            volume_name: "serverhub-db-23",
                            status: "PROVISIONING",
                            ...storedDatabase
                        }]
                    };
                }
                return { rows: [] };
            },
            release() {}
        });
        commandService.createCommand = async (
            agentId,
            commandType,
            payload
        ) => {
            queuedPayload = payload;
            assert.equal(agentId, 8);
            assert.equal(commandType, "DB_CREATE");
            return { id: 91 };
        };

        try {
            const result = await createDatabase(
                4,
                12,
                {
                    name: "test-db",
                    version: "17",
                    memoryLimit: "512m"
                }
            );
            assert.equal(result.database.id, 23);
            assert.equal(result.commandId, 91);
            assert.match(
                result.connectionString,
                /^postgresql:\/\/shdb_23:.+@db-23:5432\/serverhub_23$/
            );
            assert.equal(
                Object.hasOwn(result.database, "encrypted_password"),
                false
            );
            assert.equal(
                Object.hasOwn(queuedPayload, "password"),
                false
            );
            assert.equal(
                JSON.stringify(calls).includes(result.password),
                false
            );
        } finally {
            pool.query = originalQuery;
            pool.connect = originalConnect;
            commandService.createCommand =
                originalCreateCommand;
        }
    }
);

test(
    "rechaza agentes anteriores al contrato de PostgreSQL antes de insertar",
    async () => {
        const originalQuery = pool.query;
        let insertAttempted = false;
        pool.query = async sql => {
            if (sql.includes("SELECT a.id, a.version")) {
                return {
                    rows: [{
                        id: 8,
                        version: "1.1.12",
                        last_seen: new Date()
                    }]
                };
            }
            insertAttempted = true;
            return { rows: [] };
        };
        try {
            await assert.rejects(
                createDatabase(4, 12, { name: "test-db" }),
                error =>
                    error.statusCode === 409 &&
                    /1\.2\.0/.test(error.message)
            );
            assert.equal(insertAttempted, false);
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "solo marca un backup completado cuando el agente devuelve la ruta derivada esperada",
    async () => {
        const originalQuery = pool.query;
        const queries = [];
        pool.query = async (sql, values) => {
            queries.push({ sql, values });
            return { rows: [] };
        };
        try {
            await handleCommandCompletion({
                command_type: "DB_BACKUP",
                status: "COMPLETED",
                payload: {
                    databaseId: 23,
                    backupId: 12
                },
                result: {
                    filePath:
                        "/tmp/not-an-allowed-backup.dump",
                    sizeBytes: 100
                }
            });
            const update = queries.find(
                query =>
                    query.sql.includes(
                        "UPDATE managed_database_backups"
                    )
            );
            assert.equal(update.values[1], "FAILED");
            assert.equal(update.values[4], null);
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "registra el backup de seguridad aunque falle la restauración",
    async () => {
        const originalQuery = pool.query;
        const queries = [];
        pool.query = async (sql, values) => {
            queries.push({ sql, values });
            return { rows: [] };
        };
        try {
            await handleCommandCompletion({
                command_type: "DB_RESTORE",
                status: "FAILED",
                payload: {
                    databaseId: 23,
                    safetyBackupId: 42
                },
                result: {
                    error: "pg_restore failed",
                    safetyBackup: {
                        filePath:
                            "/var/lib/serverhub/databases/backups/instance-23/backup-42.dump",
                        sizeBytes: 512
                    }
                }
            });
            const backupUpdate = queries.find(
                query =>
                    query.sql.includes(
                        "UPDATE managed_database_backups"
                    )
            );
            assert.equal(backupUpdate.values[1], "COMPLETED");
            assert.equal(backupUpdate.values[2], 512);
            assert.equal(
                queries[1].values[1],
                "FAILED"
            );
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "inyecta secretos cifrados solo al entregar el comando al agente",
    async () => {
        const originalQuery = pool.query;
        const secret = "db-secret-example";
        const encrypted = encryptValue(secret);
        pool.query = async sql => {
            if (sql.includes("FROM managed_databases")) {
                return {
                    rows: [{
                        encrypted_password:
                            encrypted.encryptedValue,
                        password_iv: encrypted.iv,
                        password_auth_tag: encrypted.authTag
                    }]
                };
            }
            return { rows: [] };
        };
        try {
            const command = {
                command_type: "DB_CREATE",
                payload: { databaseId: 23 }
            };
            await commandService.attachCommandSecrets(command);
            assert.equal(command.payload.password, secret);
        } finally {
            pool.query = originalQuery;
        }
    }
);
