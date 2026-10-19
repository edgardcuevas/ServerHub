/**
 * Pruebas unitarias del job de umbrales. No abren Pool:
 * sustituyen alert.service en require.cache antes de cargar
 * el job.
 */

const {
    test,
    beforeEach,
    afterEach,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const path = require("path");
const Module = require("module");
const cron = require("node-cron");

const RUTA_SERVICIO =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "services",
        "alert.service.js"
    );

const RUTA_JOB =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "jobs",
        "metric-alerts.job.js"
    );

let comportamiento = () => ({
    created: 0,
    resolved: 0
});

let llamadas = 0;

function cargarJobAislado() {

    require.cache[RUTA_SERVICIO] = {
        exports: {
            evaluateMetricAlerts:
                (...args) => {

                    llamadas++;

                    return comportamiento(
                        ...args
                    );

                }
        },
        id: RUTA_SERVICIO,
        filename: RUTA_SERVICIO,
        loaded: true,
        children: [],
        paths: Module._nodeModulePaths(
            path.dirname(RUTA_SERVICIO)
        )
    };

    delete require.cache[RUTA_JOB];

    const modulo = new Module(
        "metric-alerts.job.aislado",
        null
    );

    modulo.filename = RUTA_JOB;

    modulo.paths = Module._nodeModulePaths(
        path.dirname(RUTA_JOB)
    );

    modulo.require = (p) =>
        Module._load(p, modulo, false);

    modulo._compile(
        require("fs").readFileSync(
            RUTA_JOB,
            "utf8"
        ),
        RUTA_JOB
    );

    return modulo.exports;

}

let job = null;

beforeEach(() => {

    if (job !== null) {

        job.stopMetricAlertsJob();
        job = null;

    }

    llamadas = 0;

    comportamiento = () => ({
        created: 0,
        resolved: 0
    });

    job = cargarJobAislado();

});

afterEach(() => {

    if (job !== null) {

        job.stopMetricAlertsJob();
        job = null;

    }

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

    delete require.cache[RUTA_SERVICIO];
    delete require.cache[RUTA_JOB];

});

test(
    "importar no programa nada y arrancar usa */5",
    async () => {

        assert.equal(
            llamadas,
            0
        );

        job.startMetricAlertsJob();

        const vivas = [
            ...cron.getTasks().values()
        ].filter(
            tarea =>
                tarea.getStatus() !== "stopped"
        );

        assert.equal(
            vivas.length,
            1
        );

        assert.equal(
            vivas[0].getPattern(),
            "*/5 * * * *"
        );

    }
);

test(
    "arrancar dos veces mantiene una sola tarea",
    async () => {

        job.startMetricAlertsJob();
        job.startMetricAlertsJob();

        const vivas = [
            ...cron.getTasks().values()
        ].filter(
            tarea =>
                tarea.getStatus() !== "stopped"
        );

        assert.equal(
            vivas.length,
            1
        );

    }
);

test(
    "una pasada devuelve los conteos del servicio",
    async () => {

        comportamiento = () => ({
            created: 3,
            resolved: 2
        });

        const resultado =
            await job.runMetricAlerts();

        assert.equal(
            resultado.created,
            3
        );

        assert.equal(
            resultado.resolved,
            2
        );

        assert.equal(
            resultado.failed,
            false
        );

        assert.equal(
            llamadas,
            1
        );

    }
);

test(
    "un fallo no se propaga y permite la pasada siguiente",
    async () => {

        comportamiento = () => {

            throw new Error(
                "fallo de prueba"
            );

        };

        const fallida =
            await job.runMetricAlerts();

        assert.equal(
            fallida.failed,
            true
        );

        comportamiento = () => ({
            created: 1,
            resolved: 0
        });

        const posterior =
            await job.runMetricAlerts();

        assert.equal(
            posterior.failed,
            false
        );

        assert.equal(
            posterior.created,
            1
        );

    }
);

test(
    "dos pasadas simultaneas: solo una llega al servicio",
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

                return {
                    created: 1,
                    resolved: 0
                };

            };

        const primera =
            job.runMetricAlerts();

        await new Promise(
            resolver =>
                setImmediate(resolver)
        );

        const segunda =
            await job.runMetricAlerts();

        assert.equal(
            segunda.skipped,
            true
        );

        assert.equal(
            llamadas,
            1
        );

        liberar();

        await primera;

    }
);
