const http = require("../utils/http");

const logger =
    require("../utils/logger");

const {
    generarFirmaPeticion
} = require(
    "../utils/signature"
);

const {
    generarNonce
} = require(
    "../utils/nonce"
);

const {
    loadCredentials
} = require(
    "./credentials.service"
);

const {
    executeCommand
} = require(
    "./command-executor.service"
);

const {
    reiniciarServicio
} = require(
    "./update.service"
);

const {
    decommissionAgent
} = require(
    "./decommission.service"
);

const {
    crearReportador
} = require(
    "./command-event.service"
);

/**
 * Solo los comandos que pueden durar minutos reportan progreso.
 * El resto (navegar archivos, listar servicios) no debe pagar una
 * peticion extra por ejecutarse.
 */
const COMANDOS_CON_PROGRESO =
    new Set([
        "PREPARE_SERVER",
        "APP_DEPLOY",
        "APP_LOGS",
        "APP_GENERATE_DEPLOY_KEY",
        "DB_CREATE",
        "DB_BACKUP",
        "DB_RESTORE",
        "DB_CONNECT_APPLICATION"
    ]);

/**
 * consultarComandos() ya no esta y no debe volver: era una copia
 * casi identica de consultarComandosBatch() que nadie llamaba, y
 * dos copias de la misma logica hacen que un arreglo se aplique
 * solo a la que se este usando.
 *
 * La ruta del backend NO se borra: una version anterior del
 * agente desplegada podria seguir usandola.
 */

/**
 * Cada cuanto se piden los comandos pendientes.
 *
 * Un segundo, y no menos: la navegacion por carpetas va por
 * este bucle, y con 10 s tardaba ~5 s de media y 11 en el peor
 * caso, pasandose los timeouts del frontend.
 *
 * Con 100 agentes son 100 peticiones por segundo, que Express
 * y PostgreSQL absorben sin problema. Lo que conviene abaratar
 * es la consulta del backend, no la espera.
 */
const COMMAND_POLL_INTERVAL =
    1000;

function iniciarPollingComandos() {

    consultarComandosBatch();

    setInterval(
        consultarComandosBatch,
        COMMAND_POLL_INTERVAL
    );

}


async function ejecutarYCompletar(
    command,
    credentials
) {

    let commandStatus =
        "COMPLETED";

    let result;

    const reportador =
        COMANDOS_CON_PROGRESO.has(
            command.command_type
        )
            ? crearReportador(
                command.id,
                credentials
            )
            : null;

    try {

        if (reportador) {
            reportador.stdout(
                `Iniciando ${command.command_type}`
            );
        }

        result =
            await executeCommand(
                command,
                {
                    reportEvent:
                        reportador?.emitir
                }
            );

    } catch (error) {

        commandStatus =
            "FAILED";

        result = {
            error: error.message,
            ...(error.safetyBackup
                ? {
                    safetyBackup:
                        error.safetyBackup
                }
                : {})
        };

        logger.error(
            `❌ Error ejecutando comando ${command.command_type}: ${error.message}`
        );

    } finally {

        if (reportador) {

            if (commandStatus === "FAILED") {
                reportador.stderr(
                    result.error
                );
            } else {
                reportador.stdout(
                    "Comando completado"
                );
            }

            await reportador.cerrar();

        }

    }

    const resultPayload = {
        commandId: command.id,
        status: commandStatus,
        result,
        timestamp: Date.now(),
        nonce: generarNonce()
    };

    const resultSignature =
        generarFirmaPeticion({
            method: "POST",
            path:
                "/api/agent/commands/complete",
            timestamp:
                resultPayload.timestamp,
            nonce: resultPayload.nonce,
            secret: credentials.agentSecret
        });

    try {

        await http.post(
            "/api/agent/commands/complete",
            resultPayload,
            {
                headers: {
                    "X-Agent-Token":
                        credentials.agentToken,

                    "X-Agent-Signature":
                        resultSignature
                }
            }
        );

    } finally {

        /**
         * El reinicio se lanza despues de reportar para que el
         * panel sepa que la instalacion empezo. Si el reporte
         * falla, el watchdog local devuelve la version anterior.
         */
        if (result?.restartRequired) {

            try {

                await reiniciarServicio();

            } catch (error) {

                logger.error(
                    `❌ No se pudo reiniciar el servicio: ${error.message}`
                );

            }

        }

        /**
         * La baja se ejecuta después de reportar para que el
         * panel vea el comando COMPLETED. A partir de aquí el
         * agente borra sus credenciales y termina.
         */
        if (result?.decommission) {

            decommissionAgent();

        }

    }

    logger.info(
        `✅ Comando ${command.command_type} finalizado con estado ${commandStatus}`
    );

}

async function consultarComandosBatch() {

    try {

        const credentials =
            loadCredentials();

        const payload = {
            timestamp: Date.now(),
            nonce: generarNonce()
        };

        const firma =
            generarFirmaPeticion({
                method: "POST",
                path:
                    "/api/agent/commands/pending-batch",
                timestamp:
                    payload.timestamp,
                nonce: payload.nonce,
                secret: credentials.agentSecret
            });

        const response =
            await http.post(
                "/api/agent/commands/pending-batch",
                payload,
                {
                    headers: {
                        "X-Agent-Token":
                            credentials.agentToken,

                        "X-Agent-Signature":
                            firma
                    }
                }
            );

        const commands =
            response.data.commands || [];

        if (
            commands.length === 0
        ) {
            return;
        }

        logger.info(
            `📨 ${commands.length} comandos recibidos`
        );

        const MAX_CONCURRENT =
            5;

        const commandGroups = [];

        for (
            let i = 0;
            i < commands.length;
            i += MAX_CONCURRENT
        ) {

            commandGroups.push(
                commands.slice(
                    i,
                    i + MAX_CONCURRENT
                )
            );

        }

        for (
            const group of commandGroups
        ) {

            await Promise.all(

                group.map(
                    command =>
                        ejecutarYCompletar(
                            command,
                            credentials
                        )
                )

            );

        }

    } catch (error) {

        logger.error(
            `❌ Error consultando comandos: ${
                typeof error.response?.data === "object"
                    ? JSON.stringify(error.response.data)
                    : error.response?.data || error.message
            }`
        );

    }

}

module.exports = {
    ejecutarYCompletar,
    iniciarPollingComandos
};
