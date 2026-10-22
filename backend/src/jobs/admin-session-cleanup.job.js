const cron = require("node-cron");

const logger = require("../utils/logger");

const {
    cleanupExpiredAdminSessions
} = require(
    "../services/admin-session-cleanup.service"
);

/**
 * Cada 15 minutos. La expresion solo decide CUANDO; la
 * politica de caducidad (24 h) vive en el servicio. La
 * frecuencia no cambia que se borra: una sesion no
 * sobrevive mas de 24 h 15 min tras caducar.
 */
const CRON_EXPRESSION =
    "*/15 * * * *";

const EXECUTION_STARTUP =
    "startup";

const EXECUTION_SCHEDULED =
    "scheduled";

const SKIP_MESSAGE =
    "Limpieza de sesiones administrativas " +
    "omitida: ejecución anterior activa";

const SUCCESS_MESSAGE =
    "Sesiones administrativas expiradas " +
    "eliminadas: ";

const ERROR_MESSAGE =
    "Error limpiando sesiones administrativas " +
    "expiradas";

// Evita solapamientos dentro de esta instancia.
let isRunning = false;

let scheduledTask = null;

let startupPromise = null;

// Nunca rechaza, y el resultado no lleva tokens ni datos internos.
async function runAdminSessionCleanup(
    execution = EXECUTION_SCHEDULED
) {

    if (isRunning) {

        logger.info(SKIP_MESSAGE);

        return {
            skipped: true,
            failed: false,
            deletedCount: 0,
            execution
        };

    }

    isRunning = true;

    try {

        const resultado =
            await cleanupExpiredAdminSessions();

        const deletedCount =
            resultado.deletedCount;

        logger.info(
            SUCCESS_MESSAGE + deletedCount
        );

        return {
            skipped: false,
            failed: false,
            deletedCount,
            execution
        };

    } catch (error) {

        /**
         * Texto fijo, sin error.message: PostgreSQL puede
         * incluir query, detail y hint en el error.
         */
        logger.error(ERROR_MESSAGE);

        return {
            skipped: false,
            failed: true,
            deletedCount: 0,
            execution
        };

    } finally {

        isRunning = false;

    }

}

// Programa el cron y lanza la pasada inicial sin bloquear app.listen.
function startAdminSessionCleanupJob() {

    if (scheduledTask !== null) {
        return controlDelJob;
    }

    scheduledTask =
        cron.schedule(
            CRON_EXPRESSION,
            () =>
                runAdminSessionCleanup(
                    EXECUTION_SCHEDULED
                )
        );

    startupPromise =
        runAdminSessionCleanup(
            EXECUTION_STARTUP
        );

    startupPromise.catch(() => {});

    return controlDelJob;

}

function stopAdminSessionCleanupJob() {

    if (scheduledTask === null) {
        return false;
    }

    try {

        scheduledTask.stop();

        scheduledTask.destroy();

    } finally {

        scheduledTask = null;
        startupPromise = null;

    }

    return true;

}

/**
 * Objeto de control.
 *
 * Es un unico objeto a nivel de modulo, de modo que
 * arrancas y detienes siempre la misma tarea.
 */
const controlDelJob = {

    start: startAdminSessionCleanupJob,

    stop: stopAdminSessionCleanupJob,

    /**
     * Permite ejecutar una pasada bajo demanda, sin esperar
     * 15 minutos. Es lo que usan las pruebas de
     * integracion, sin arrancar cron.
     */
    runNow: runAdminSessionCleanup,

    /**
     * Promesa de la pasada inicial, o null si el job no
     * esta arrancado. Permite esperarla en las pruebas.
     */
    getStartupPromise: () => startupPromise,

    getStatus: () =>
        scheduledTask === null
            ? "detenido"
            : scheduledTask.getStatus(),

    isScheduled: () =>
        scheduledTask !== null,

    /**
     * Expresion y origenes se exponen para que las pruebas
     * puedan verificar el contrato sin hardcodearlo dos
     * veces. isRunning NO se exporta: la bandera es
     * deliberadamente privada.
     */
    CRON_EXPRESSION,
    EXECUTION_STARTUP,
    EXECUTION_SCHEDULED
};

module.exports = {
    startAdminSessionCleanupJob,
    runAdminSessionCleanup
};
