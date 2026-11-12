const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    resolveUpdateAttempts
} = require(
    "../services/agent-update.service"
);

const CRON_EXPRESSION =
    "*/10 * * * * *";

let isRunning = false;

let scheduledTask = null;

async function runAgentUpdateJob(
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
            await resolveUpdateAttempts();

        return {
            skipped: false,
            failed: false,
            ...resumen,
            execution
        };

    } catch (error) {

        logger.error(
            "Error resolviendo actualizaciones de agentes",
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

function startAgentUpdateJob() {

    if (scheduledTask !== null) {
        return scheduledTask;
    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runAgentUpdateJob(
                    "scheduled"
                )
        );

    return scheduledTask;

}

function stopAgentUpdateJob() {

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
    startAgentUpdateJob,
    stopAgentUpdateJob,
    runAgentUpdateJob,
    CRON_EXPRESSION
};
