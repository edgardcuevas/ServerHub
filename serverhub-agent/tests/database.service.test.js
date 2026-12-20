const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
    createDatabase,
    removeDatabase,
    restoreDatabase,
    identifiers
} = require("../src/services/database.service");

function commandError(exitCode = 1) {
    const error = new Error("not found");
    error.exitCode = exitCode;
    return error;
}

test(
    "crea PostgreSQL en red interna sin publicar puertos y guarda el secreto con permisos privados",
    async () => {
        const root = fs.mkdtempSync(
            path.join(os.tmpdir(), "serverhub-db-test-")
        );
        const calls = [];
        const execute = async ({ args }) => {
            calls.push(args);
            if (
                args[0] === "network" &&
                args[1] === "inspect" &&
                args[2] !== "--format"
            ) {
                throw commandError();
            }
            if (
                args[0] === "volume" &&
                args[1] === "inspect" &&
                args[2] !== "--format"
            ) {
                throw commandError();
            }
            if (
                args[0] === "container" ||
                (
                    args[0] === "inspect" &&
                    args[1] === "--format"
                )
            ) {
                throw commandError();
            }
            if (
                args[0] === "exec" &&
                args[2] === "pg_isready"
            ) {
                return { stdout: "accepting connections" };
            }
            if (
                args[0] === "network" &&
                args[1] === "inspect"
            ) {
                return { stdout: "true" };
            }
            if (
                args[0] === "volume" &&
                args[1] === "inspect"
            ) {
                return { stdout: "true" };
            }
            if (
                args[0] === "inspect" &&
                args[1] === "--format"
            ) {
                return { stdout: "true" };
            }
            return { stdout: "" };
        };
        try {
            const result = await createDatabase(
                {
                    databaseId: 31,
                    databaseName: "serverhub_31",
                    databaseUser: "shdb_31",
                    password: "A".repeat(43),
                    version: "17",
                    memoryLimit: "512m"
                },
                () => {},
                {
                    execute,
                    paths: {
                        secretRoot:
                            path.join(root, "secrets"),
                        backupRoot:
                            path.join(root, "backups")
                    },
                    platform: "linux"
                }
            );
            const run = calls.find(
                args => args[0] === "run"
            );
            const networkCreate = calls.find(
                args =>
                    args[0] === "network" &&
                    args[1] === "create"
            );
            const secretPath =
                path.join(
                    root,
                    "secrets",
                    "instance-31.secret"
                );

            assert.ok(networkCreate.includes("--internal"));
            assert.ok(run);
            assert.equal(run.includes("-p"), false);
            assert.ok(
                run.includes(
                    `${secretPath}:/run/secrets/serverhub-postgres-password:ro,Z`
                )
            );
            assert.equal(
                run.some(argument =>
                    argument.includes("A".repeat(20))
                ),
                false
            );
            if (process.platform !== "win32") {
                assert.equal(
                    fs.statSync(secretPath).mode & 0o777,
                    0o600
                );
            }
            assert.equal(result.status, "RUNNING");
        } finally {
            fs.rmSync(root, {
                recursive: true,
                force: true
            });
        }
    }
);

test(
    "rechaza la gestión de bases de datos fuera de Linux antes de invocar Docker",
    async () => {
        let invoked = false;
        await assert.rejects(
            createDatabase(
                {
                    databaseId: 1,
                    databaseName: "serverhub_1",
                    databaseUser: "shdb_1",
                    password: "A".repeat(43),
                    version: "17",
                    memoryLimit: "512m"
                },
                () => {},
                {
                    platform: "win32",
                    execute: async () => {
                        invoked = true;
                    }
                }
            ),
            /solo están disponibles en Linux/i
        );
        assert.equal(invoked, false);
    }
);

test(
    "rechaza versiones, nombres y límites de memoria fuera de la lista admitida",
    async () => {
        const execute = async () => {
            assert.fail("No debe invocar Docker");
        };
        for (const payload of [
            {
                databaseId: 1,
                databaseName: "valid_db",
                databaseUser: "valid_user",
                password: "A".repeat(43),
                version: "latest",
                memoryLimit: "512m"
            },
            {
                databaseId: 1,
                databaseName: "valid_db",
                databaseUser: "valid_user",
                password: "A".repeat(43),
                version: "17",
                memoryLimit: "unlimited"
            },
            {
                databaseId: 1,
                databaseName: "invalid-name",
                databaseUser: "valid_user",
                password: "A".repeat(43),
                version: "17",
                memoryLimit: "512m"
            }
        ]) {
            await assert.rejects(
                createDatabase(
                    payload,
                    () => {},
                    {
                        execute,
                        platform: "linux"
                    }
                )
            );
        }
    }
);

test(
    "no elimina la instancia si quedan contenedores conectados a su red",
    async () => {
        const root = fs.mkdtempSync(
            path.join(os.tmpdir(), "serverhub-db-remove-")
        );
        const calls = [];
        const execute = async ({ args }) => {
            calls.push(args);
            if (
                args[0] === "network" &&
                args[1] === "inspect" &&
                args[2] !== "--format"
            ) {
                return { stdout: "network" };
            }
            if (
                args[0] === "network" &&
                args[1] === "inspect" &&
                args[2] === "--format"
            ) {
                return {
                    stdout: JSON.stringify({
                        app: { Name: "serverhub-demo" }
                    })
                };
            }
            return { stdout: "" };
        };
        try {
            await assert.rejects(
                removeDatabase(
                    {
                        databaseId: 4,
                        confirmDelete: true
                    },
                    () => {},
                    {
                        execute,
                        paths: {
                            secretRoot:
                                path.join(root, "secrets"),
                            backupRoot:
                                path.join(root, "backups")
                        },
                        platform: "linux"
                    }
                ),
                /desconéctalas/i
            );
            assert.equal(
                calls.some(args =>
                    ["rm", "volume"].includes(args[0])
                ),
                false
            );
        } finally {
            fs.rmSync(root, {
                recursive: true,
                force: true
            });
        }
    }
);

test(
    "conserva y devuelve el backup de seguridad si falla la restauración",
    async () => {
        const root = fs.mkdtempSync(
            path.join(os.tmpdir(), "serverhub-db-restore-")
        );
        const backupRoot = path.join(root, "backups");
        const paths = {
            secretRoot: path.join(root, "secrets"),
            backupRoot
        };
        const originalPath = path.join(
            backupRoot,
            "instance-31",
            "backup-7.dump"
        );
        fs.mkdirSync(path.dirname(originalPath), {
            recursive: true
        });
        fs.writeFileSync(originalPath, "original dump");
        const calls = [];
        const execute = async ({ args }) => {
            calls.push(args);
            if (
                args[0] === "cp" &&
                args[1].includes(":") &&
                args[1].includes("serverhub-backup-")
            ) {
                fs.writeFileSync(args[2], "safety dump");
            }
            if (args.includes("pg_restore")) {
                throw commandError();
            }
            return { stdout: "" };
        };

        try {
            await assert.rejects(
                restoreDatabase(
                    {
                        databaseId: 31,
                        databaseName: "serverhub_31",
                        databaseUser: "shdb_31",
                        backupId: 7,
                        safetyBackupId: 99,
                        confirmRestore: true
                    },
                    () => {},
                    {
                        execute,
                        paths,
                        platform: "linux"
                    }
                ),
                error => {
                    assert.equal(
                        error.safetyBackup?.backupId,
                        99
                    );
                    assert.equal(
                        fs.existsSync(
                            error.safetyBackup.filePath
                        ),
                        true
                    );
                    return true;
                }
            );
            assert.ok(
                calls.some(args =>
                    args.includes("pg_restore")
                )
            );
            assert.ok(
                calls.some(args =>
                    args.includes("--if-exists")
                )
            );
        } finally {
            fs.rmSync(root, {
                recursive: true,
                force: true
            });
        }
    }
);

test(
    "deriva nombres de recursos a partir de un ID positivo",
    () => {
        assert.equal(
            identifiers(7).networkName,
            "serverhub-db-7"
        );
        assert.throws(
            () => identifiers(0),
            /Identificador de base de datos no válido/
        );
    }
);
