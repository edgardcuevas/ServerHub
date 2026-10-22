/**
 * Guardas de no-solapamiento de los dos jobs que no las tenian.
 * Se cargan aislados para no abrir PostgreSQL.
 */

const {
    test,
    beforeEach,
    afterEach,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const path =
    require("path");

const Module =
    require("module");

const cron =
    require("node-cron");

const RUTA_ALERTAS =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "services",
        "alert.service.js"
    );

const RUTA_METRICAS =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "services",
        "metrics-cleanup.service.js"
    );

const RUTA_OFFLINE =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "jobs",
        "agent-offline.job.js"
    );

const RUTA_LIMPIEZA =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "jobs",
        "metrics-cleanup.job.js"
    );

let llamadas = 0;

let comportamiento =
    async () => undefined;

function servicioAislado(
    ruta,
    nombreFuncion
) {

    return {
        exports: {
            [nombreFuncion]:
                (...args) => {

                    llamadas++;

                    return comportamiento(
                        ...args
                    );

                }
        },
        id: ruta,
        filename: ruta,
        loaded: true,
        children: [],
        paths: Module._nodeModulePaths(
            path.dirname(ruta)
        )
    };

}

function cargarJob(
    rutaJob
) {

    delete require.cache[rutaJob];

    const modulo =
        new Module(
            rutaJob + ".aislado",
            null
        );

    modulo.filename = rutaJob;

    modulo.paths =
        Module._nodeModulePaths(
            path.dirname(rutaJob)
        );

    modulo.require = (p) =>
        Module._load(p, modulo, false);

    modulo._compile(
        require("fs").readFileSync(
            rutaJob,
            "utf8"
        ),
        rutaJob
    );

    return modulo.exports;

}

let offline = null;
let limpieza = null;

beforeEach(() => {

    if (offline !== null) {

        offline.stopAgentOfflineJob();

    }

    if (limpieza !== null) {

        limpieza.stopMetricsCleanupJob();

    }

    llamadas = 0;

    comportamiento =
        async () => undefined;

    require.cache[RUTA_ALERTAS] =
        servicioAislado(
            RUTA_ALERTAS,
            "checkOfflineAgents"
        );

    require.cache[RUTA_METRICAS] =
        servicioAislado(
            RUTA_METRICAS,
            "cleanupOldMetrics"
        );

    offline =
        cargarJob(RUTA_OFFLINE);

    limpieza =
        cargarJob(RUTA_LIMPIEZA);

});

afterEach(() => {

    offline.stopAgentOfflineJob();
    limpieza.stopMetricsCleanupJob();

    offline = null;
    limpieza = null;

    for (
        const tarea of cron.getTasks().values()
    ) {

        assert.equal(
            tarea.getStatus(),
            "stopped",
            "no deben quedar tareas vivas"
        );

    }

});

after(() => {

    delete require.cache[RUTA_ALERTAS];
    delete require.cache[RUTA_METRICAS];
    delete require.cache[RUTA_OFFLINE];
    delete require.cache[RUTA_LIMPIEZA];

});

test(
    "importar no programa nada y arrancar usa sus expresiones",
    () => {

        assert.equal(llamadas, 0);

        offline.startAgentOfflineJob();
        limpieza.startMetricsCleanupJob();

        const vivas = [
            ...cron.getTasks().values()
        ].filter(
            tarea =>
                tarea.getStatus() !== "stopped"
        );

        assert.equal(vivas.length, 2);

        const expresiones =
            vivas.map(
                tarea => tarea.getPattern()
            );

        assert.deepEqual(
            expresiones.sort(),
            ["*/5 * * * *", "0 3 * * *"]
        );

    }
);

test(
    "arrancar dos veces mantiene una sola tarea",
    () => {

        offline.startAgentOfflineJob();
        offline.startAgentOfflineJob();

        assert.equal(
            [
                ...cron.getTasks().values()
            ].filter(
                tarea =>
                    tarea.getStatus() !==
                    "stopped"
            ).length,
            1
        );

    }
);

test(
    "offline: una pasada correcta informa del resultado",
    async () => {

        const resultado =
            await offline.runAgentOffline();

        assert.equal(resultado.skipped, false);
        assert.equal(resultado.failed, false);
        assert.equal(llamadas, 1);

    }
);

test(
    "limpieza: una pasada devuelve las filas borradas",
    async () => {

        comportamiento =
            async () => 7;

        const resultado =
            await limpieza.runMetricsCleanup();

        assert.equal(resultado.deleted, 7);
        assert.equal(resultado.failed, false);
        assert.equal(llamadas, 1);

    }
);

test(
    "un fallo no se propaga y permite la siguiente pasada",
    async () => {

        comportamiento =
            async () => {

                throw new Error(
                    "fallo de prueba"
                );

            };

        const fallida =
            await offline.runAgentOffline();

        assert.equal(fallida.failed, true);

        comportamiento =
            async () => undefined;

        const posterior =
            await offline.runAgentOffline();

        assert.equal(posterior.failed, false);
        assert.equal(llamadas, 2);

    }
);

test(
    "offline: dos pasadas simultaneas, solo una llega al servicio",
    async () => {

        let liberar;

        const espera =
            new Promise(
                resolver => {

                    liberar = resolver;

                }
            );

        comportamiento =
            async () => {

                await espera;

            };

        const primera =
            offline.runAgentOffline();

        await new Promise(
            resolver =>
                setImmediate(resolver)
        );

        const segunda =
            await offline.runAgentOffline();

        assert.equal(segunda.skipped, true);
        assert.equal(llamadas, 1);

        liberar();

        await primera;

    }
);

test(
    "limpieza: dos pasadas simultaneas, solo una borra",
    async () => {

        let liberar;

        const espera =
            new Promise(
                resolver => {

                    liberar = resolver;

                }
            );

        comportamiento =
            async () => {

                await espera;

                return 3;

            };

        const primera =
            limpieza.runMetricsCleanup();

        await new Promise(
            resolver =>
                setImmediate(resolver)
        );

        const segunda =
            await limpieza.runMetricsCleanup();

        assert.equal(segunda.skipped, true);
        assert.equal(segunda.deleted, 0);
        assert.equal(llamadas, 1);

        liberar();

        assert.equal(
            (await primera).deleted,
            3
        );

    }
);
