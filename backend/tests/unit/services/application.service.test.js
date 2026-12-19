const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const pool =
    require(
        "../../../src/config/db"
    );
const {
    createApplication,
    deployApplication,
    createApplicationZipUpload,
    handleZipUploadCompletion,
    handleCommandCompletion
} =
    require(
        "../../../src/services/application.service"
    );

test(
    "no encola un despliegue ZIP hasta que el archivo se haya subido",
    async () => {
        const originalQuery =
            pool.query;

        pool.query =
            async (query) => {
                if (
                    query.includes(
                        "SELECT a.id, a.version"
                    )
                ) {
                    return {
                        rows: [
                            {
                                id: 4,
                                last_seen:
                                    new Date()
                            }
                        ]
                    };
                }

                if (
                    query.includes(
                        "SELECT app.*"
                    )
                ) {
                    return {
                        rows: [
                            {
                                id: 42,
                                source_type: "ZIP",
                                source:
                                    "ZIP_UPLOAD_PENDING"
                            }
                        ]
                    };
                }

                assert.fail(
                    "No deben leerse variables ni crear comandos"
                );
            };

        try {
            await assert.rejects(
                deployApplication(
                    9,
                    12,
                    42
                ),
                error =>
                    error.statusCode === 409 &&
                    /subir el archivo ZIP/.test(
                        error.message
                    )
            );
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "crea una transferencia ZIP solo desde una preparación completada de la misma aplicación",
    async () => {
        const originalQuery =
            pool.query;
        const queries = [];
        const uploadPath =
            "/home/agent/.serverhub/app-uploads/app-42/source.zip";

        pool.query =
            async (query, values) => {
                queries.push({
                    query,
                    values
                });

                if (
                    query.includes(
                        "SELECT a.id, a.version"
                    )
                ) {
                    return {
                        rows: [
                            {
                                id: 4,
                                last_seen:
                                    new Date()
                            }
                        ]
                    };
                }

                if (
                    query.includes(
                        "SELECT app.*"
                    )
                ) {
                    return {
                        rows: [
                            {
                                id: 42,
                                source_type: "ZIP"
                            }
                        ]
                    };
                }

                if (
                    query.includes(
                        "FROM agent_commands"
                    )
                ) {
                    return {
                        rows: [
                            {
                                command_type:
                                    "APP_PREPARE_ZIP_UPLOAD",
                                status:
                                    "COMPLETED",
                                payload: {
                                    applicationId: 42
                                },
                                result: {
                                    uploadPath
                                }
                            }
                        ]
                    };
                }

                if (
                    query.includes(
                        "INSERT INTO file_transfers"
                    )
                ) {
                    return {
                        rows: [
                            {
                                transfer_id:
                                    "transfer-123",
                                status:
                                    "PENDING"
                            }
                        ]
                    };
                }

                assert.fail(
                    "Consulta inesperada"
                );
            };

        try {
            const result =
                await createApplicationZipUpload(
                    9,
                    12,
                    42,
                    99
                );
            const transferQuery =
                queries.find(
                    item =>
                        item.query.includes(
                            "INSERT INTO file_transfers"
                        )
                );

            assert.deepEqual(
                result,
                {
                    transferId:
                        "transfer-123",
                    status: "PENDING"
                }
            );
            assert.match(
                transferQuery.values[0],
                /^[0-9a-f-]{36}$/
            );
            assert.deepEqual(
                transferQuery.values.slice(
                    1,
                    6
                ),
                [
                    12,
                    9,
                    "UPLOAD",
                    "app-42.zip",
                    uploadPath
                ]
            );
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "createApplication rechaza healthchecks inválidos antes de abrir una transacción",
    async () => {
        const originalQuery =
            pool.query;
        const originalConnect =
            pool.connect;
        let connected = false;

        pool.query =
            async () => ({
                rows: [
                    {
                        id: 4,
                        version: "1.0.0",
                        last_seen: new Date()
                    }
                ]
            });
        pool.connect =
            async () => {
                connected = true;
                throw new Error(
                    "No debería abrir la transacción"
                );
            };

        try {
            await assert.rejects(
                createApplication(
                    9,
                    12,
                    {
                        name: "demo",
                        sourceType: "IMAGE",
                        source: "nginx:alpine",
                        healthcheck:
                            "curl /health\nanother-command"
                    }
                ),
                error =>
                    error.statusCode === 400 &&
                    /healthcheck/.test(
                        error.message
                    )
            );
            assert.equal(connected, false);
        } finally {
            pool.query = originalQuery;
            pool.connect = originalConnect;
        }
    }
);

test(
    "actualiza la fuente de la aplicación al completar una transferencia ZIP válida",
    async () => {
        const originalQuery =
            pool.query;
        const updates = [];
        const uploadPath =
            "/home/agent/.serverhub/app-uploads/app-42/source.zip";

        pool.query =
            async (query, values) => {
                if (
                    query.includes(
                        "SELECT server_id, file_path"
                    )
                ) {
                    assert.deepEqual(
                        values,
                        ["transfer-1"]
                    );
                    return {
                        rows: [
                            {
                                server_id: 12,
                                file_path: uploadPath
                            }
                        ]
                    };
                }

                if (
                    query.includes(
                        "UPDATE applications"
                    )
                ) {
                    updates.push(values);
                    return { rows: [] };
                }

                assert.fail(
                    "Consulta inesperada"
                );
            };

        try {
            await handleZipUploadCompletion({
                status: "COMPLETED",
                payload: {
                    transferId: "transfer-1"
                }
            });

            assert.deepEqual(
                updates,
                [[42, uploadPath, 12]]
            );
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "ignora la finalización ZIP si el comando falla o la ruta no es válida",
    async () => {
        const originalQuery =
            pool.query;
        let queries = 0;

        pool.query =
            async () => {
                queries += 1;
                return { rows: [] };
            };

        try {
            await handleZipUploadCompletion({
                status: "FAILED",
                payload: {
                    transferId: "transfer-1"
                }
            });
            assert.equal(queries, 0);

            pool.query =
                async (query) => {
                    queries += 1;
                    assert.match(
                        query,
                        /SELECT server_id, file_path/
                    );
                    return {
                        rows: [
                            {
                                server_id: 12,
                                file_path:
                                    "/home/agent/other/app-42/source.zip"
                            }
                        ]
                    };
                };

            await handleZipUploadCompletion({
                status: "COMPLETED",
                payload: {
                    transferId: "transfer-1"
                }
            });
            assert.equal(queries, 1);
        } finally {
            pool.query = originalQuery;
        }
    }
);

test(
    "APP_STOP completado persiste el estado STOPPED",
    async () => {
        const originalQuery =
            pool.query;
        const llamadas = [];

        pool.query =
            async (sql, params = []) => {
                llamadas.push({
                    sql: String(sql),
                    params
                });
                return { rows: [], rowCount: 0 };
            };

        try {
            await handleCommandCompletion({
                id: 1,
                command_type: "APP_STOP",
                status: "COMPLETED",
                payload: { applicationId: 7 },
                result: {}
            });
        } finally {
            pool.query = originalQuery;
        }

        const update = llamadas.find(
            c =>
                c.sql.includes("UPDATE applications") &&
                c.sql.includes("status = $2")
        );

        assert.ok(update, "debe actualizar applications");
        assert.equal(update.params[0], 7);
        assert.equal(update.params[1], "STOPPED");
    }
);

test(
    "APP_START completado persiste el estado RUNNING",
    async () => {
        const originalQuery =
            pool.query;
        const llamadas = [];

        pool.query =
            async (sql, params = []) => {
                llamadas.push({
                    sql: String(sql),
                    params
                });
                return { rows: [], rowCount: 0 };
            };

        try {
            await handleCommandCompletion({
                id: 2,
                command_type: "APP_START",
                status: "COMPLETED",
                payload: { applicationId: 8 },
                result: {}
            });
        } finally {
            pool.query = originalQuery;
        }

        const update = llamadas.find(
            c =>
                c.sql.includes("UPDATE applications") &&
                c.sql.includes("status = $2")
        );

        assert.ok(update, "debe actualizar applications");
        assert.equal(update.params[1], "RUNNING");
    }
);
