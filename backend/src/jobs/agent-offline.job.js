const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    checkOfflineAgents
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
    "Revision de agentes offline omitida: " +
    "ejecucion anterior activa";

const ERROR_MESSAGE =
    "Error verificando agentes offline";

/**
 * Protege esta instancia, no varias replicas. Dos pasadas
 * solapadas no corromperian nada, pero repetirian trabajo.
 */
let isRunning = false;

let scheduledTask = null;

async function runAgentOffline(
    execution = "scheduled"
) {

    if (isRunning) {

        logger.info(SKIP_MESSAGE);

        return {
            skipped: true,
            failed: false,
            execution
        };

    }

    isRunning = true;

    try {

        const resumen =
            (await checkOfflineAgents()) || {};

        let notified = 0;

        try {

            notified =
                await enqueueAlertEvents(resumen);

        } catch (error) {

            logger.error(
                "No se pudieron encolar las notificaciones de agentes offline",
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
            execution
        };

    } finally {

        isRunning = false;

    }

}

function startAgentOfflineJob() {

    if (scheduledTask !== null) {

        return scheduledTask;

    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runAgentOffline(
                    "scheduled"
                )
        );

    return scheduledTask;

}

function stopAgentOfflineJob() {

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
    startAgentOfflineJob,
    stopAgentOfflineJob,
    runAgentOffline,
    CRON_EXPRESSION
};
