const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    evaluateMetricAlerts
} = require(
    "../services/alert.service"
);

const {
    enqueueAlertEvents
} = require(
    "../services/notification.service"
);

const CRON_EXPRESSION =
    "*/5 * * * *";

const SKIP_MESSAGE =
    "Evaluacion de umbrales omitida: " +
    "ejecucion anterior activa";

const ERROR_MESSAGE =
    "Error evaluando umbrales de metricas";

/**
 * Misma guarda que el resto de jobs: protege esta
 * instancia, no varias replicas. Dos pasadas simultaneas
 * no corromperian nada, pero repetirian trabajo.
 */
let isRunning = false;

let scheduledTask = null;

async function runMetricAlerts(
    execution = "scheduled"
) {

    if (isRunning) {

        logger.info(SKIP_MESSAGE);

        return {
            skipped: true,
            failed: false,
            created: 0,
            resolved: 0,
            execution
        };

    }

    isRunning = true;

    try {

        const resumen =
            (await evaluateMetricAlerts()) || {};

        let notified = 0;

        try {

            notified =
                await enqueueAlertEvents(resumen);

        } catch (error) {

            logger.error(
                "No se pudieron encolar las notificaciones de métricas",
                { error: error.message }
            );

        }

        return {
            skipped: false,
            failed: false,
            created: resumen.created ?? 0,
            resolved: resumen.resolved ?? 0,
            notified,
            execution
        };

    } catch (error) {

        logger.error(ERROR_MESSAGE);

        return {
            skipped: false,
            failed: true,
            created: 0,
            resolved: 0,
            execution
        };

    } finally {

        isRunning = false;

    }

}

function startMetricAlertsJob() {

    if (
        scheduledTask !== null
    ) {

        return scheduledTask;

    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runMetricAlerts(
                    "scheduled"
                )
        );

    return scheduledTask;

}

function stopMetricAlertsJob() {

    if (
        scheduledTask === null
    ) {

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
    startMetricAlertsJob,
    stopMetricAlertsJob,
    runMetricAlerts,
    CRON_EXPRESSION
};
