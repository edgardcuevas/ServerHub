const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const pool =
    require(
        "../../../src/config/db"
    );
const {
    createApplication
} =
    require(
        "../../../src/services/application.service"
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
