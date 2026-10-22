const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    cleanupOldMetrics
} = require(
    "../services/metrics-cleanup.service"
);

const CRON_EXPRESSION =
    "0 3 * * *";

const SKIP_MESSAGE =
    "Limpieza de metricas omitida: " +
    "ejecucion anterior activa";

const ERROR_MESSAGE =
    "Error limpiando metricas";

/**
 * Protege esta instancia, no varias replicas. Sin la guarda,
 * una pasada lenta y la del dia siguiente podrian solaparse.
 */
let isRunning = false;

let scheduledTask = null;

async function runMetricsCleanup(
    execution = "scheduled"
) {

    if (isRunning) {

        logger.info(SKIP_MESSAGE);

        return {
            skipped: true,
            failed: false,
            deleted: 0,
            execution
        };

    }

    isRunning = true;

    try {

        const deleted =
            await cleanupOldMetrics();

        logger.info(
            `🧹 Métricas eliminadas: ${deleted}`
        );

        return {
            skipped: false,
            failed: false,
            deleted,
            execution
        };

    } catch (error) {

        logger.error(ERROR_MESSAGE);

        return {
            skipped: false,
            failed: true,
            deleted: 0,
            execution
        };

    } finally {

        isRunning = false;

    }

}

function startMetricsCleanupJob() {

    if (scheduledTask !== null) {

        return scheduledTask;

    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runMetricsCleanup(
                    "scheduled"
                )
        );

    return scheduledTask;

}

function stopMetricsCleanupJob() {

    if (scheduledTask === null) {

        return false;

    }

    try {

        scheduledTask.stop();
        scheduledTask.destroy();

    } finally {

        scheduledTask = null;

    }

    return true;

}

module.exports = {
    startMetricsCleanupJob,
    stopMetricsCleanupJob,
    runMetricsCleanup,
    CRON_EXPRESSION
};
