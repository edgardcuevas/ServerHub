const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    dispatchPending
} = require(
    "../services/notification.service"
);

/**
 * Cada 30 segundos vacia la cola de notificaciones.
 *
 * El job de alertas solo encola, asi que este es el unico lugar
 * donde se habla con SMTP, webhooks y Telegram. Un fallo de red
 * se reintenta sin afectar a la evaluacion de metricas.
 */
const CRON_EXPRESSION =
    "*/30 * * * * *";

const SKIP_MESSAGE =
    "Envio de notificaciones omitido: " +
    "ejecucion anterior activa";

const ERROR_MESSAGE =
    "Error enviando notificaciones pendientes";

let isRunning = false;

let scheduledTask = null;

async function runNotifications(
    execution = "scheduled"
) {

    if (isRunning) {

        logger.info(SKIP_MESSAGE);

        return {
            skipped: true,
            failed: false,
            processed: 0,
            sent: 0,
            execution
        };

    }

    isRunning = true;

    try {

        const resumen =
            await dispatchPending();

        return {
            skipped: false,
            failed: false,
            processed: resumen.processed,
            sent: resumen.sent,
            execution
        };

    } catch (error) {

        logger.error(ERROR_MESSAGE);

        return {
            skipped: false,
            failed: true,
            processed: 0,
            sent: 0,
            execution
        };

    } finally {

        isRunning = false;

    }

}

function startNotificationsJob() {

    if (scheduledTask !== null) {

        return scheduledTask;

    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runNotifications(
                    "scheduled"
                )
        );

    return scheduledTask;

}

function stopNotificationsJob() {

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
    startNotificationsJob,
    stopNotificationsJob,
    runNotifications,
    CRON_EXPRESSION
};
