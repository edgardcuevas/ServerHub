const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    resolveStalePreparations
} = require(
    "../services/server-preparation.service"
);

const CRON_EXPRESSION =
    "*/1 * * * *";

let isRunning = false;

let scheduledTask = null;

async function runPreparationCleanupJob(
    execution = "scheduled"
) {

    if (isRunning) {

        return {
            skipped: true,
            failed: false,
            execution
        };

    }

    isRunning = true;

    try {

        const resumen =
            await resolveStalePreparations();

        if (resumen.timedOut > 0) {

            logger.warn(
                "Pasos de preparación vencidos",
                { timedOut: resumen.timedOut }
            );

        }

        return {
            skipped: false,
            failed: false,
            ...resumen,
            execution
        };

    } catch (error) {

        logger.error(
            "Error resolviendo pasos de preparación vencidos",
            { error: error.message }
        );

        return {
            skipped: false,
            failed: true,
            execution
        };

    } finally {

        isRunning = false;

    }

}

function startPreparationCleanupJob() {

    if (scheduledTask !== null) {
        return scheduledTask;
    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runPreparationCleanupJob(
                    "scheduled"
                )
        );

    return scheduledTask;

}

function stopPreparationCleanupJob() {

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
    startPreparationCleanupJob,
    stopPreparationCleanupJob,
    runPreparationCleanupJob,
    CRON_EXPRESSION
};
