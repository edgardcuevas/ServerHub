const {
    listarProcesos,
    obtenerDetallesProceso,
    clasificarProceso,
    matarProceso,
    iniciarProceso,
    obtenerArbolProcesos
} = require(
    "./process.service"
);

const {
    listarServicios,
    iniciarServicio,
    detenerServicio,
    reiniciarServicio,
    obtenerDetallesServicio
} = require(
    "./service.service"
);

const {
    listarArchivos,
    buscarArchivos,
    leerArchivo,
    escribirArchivo,
    crearCarpeta,
    renombrar,
    eliminar,
    mover
} = require(
    "./file.service"
);

const {
    obtenerInformacionSistema,
    reiniciarServidor,
    obtenerSistemaOperativo
} = require(
    "./system.service"
);

const {
    streamDownload,
    streamUpload
} = require(
    "./transfer.service"
);


const {
    descubrirTecnologias
} = require(
    "./technology.service"
);

const {
    actualizarAgente
} = require(
    "./update.service"
);

const {
    ejecutarPasoPreparacion
} = require(
    "./preparation.service"
);
const {
    deployApplication,
    runContainerCommand,
    generateDeployKey,
    prepareZipUpload
} = require(
    "./application.service"
);
const caddy =
    require(
        "./caddy.service"
    );
const databaseService =
    require(
        "./database.service"
    );

async function executeCommand(
    command,
    contexto = {}
) {

    switch (
        command.command_type
    ) {

        case "PING":

            return {
                message: "PONG"
            };

        case "LIST_PROCESSES":

            return {
                processes:
                    await listarProcesos()
            };

            case "GET_PROCESS_DETAILS":

    return await obtenerDetallesProceso(
        command.payload?.pid
    );

            case "GET_SERVICE_DETAILS":

    return await obtenerDetallesServicio(
        command.payload?.serviceName
    );

        case "CLASSIFY_PROCESS":

    return await clasificarProceso(
        command.payload?.pid
    );


            case "GET_PROCESS_TREE":

    return await obtenerArbolProcesos();

        case "KILL_PROCESS":

    return await matarProceso(
        command.payload?.pid
    );

        case "START_PROCESS":

    return await iniciarProceso({
        executable:
            command.payload?.executable,
        args:
            command.payload?.args,
        workingDirectory:
            command.payload
                ?.workingDirectory
    });


        case "LIST_SERVICES":

            return {
                services:
                    await listarServicios()
            };

        case "START_SERVICE":

            return await iniciarServicio(
                command.payload?.serviceName
            );

        case "STOP_SERVICE":

    return await detenerServicio(
        command.payload?.serviceName
    );

        case "RESTART_SERVICE":

    return await reiniciarServicio(
        command.payload?.serviceName
    );

        case "FILE_BROWSER":

    return await listarArchivos(
        command.payload?.path
    );

        case "DOWNLOAD_FILE":

    return await leerArchivo(
        command.payload?.path
    );

        case "UPLOAD_FILE":

    return await escribirArchivo(
        command.payload?.path,
        command.payload?.content
    );

        case "CREATE_FOLDER":

    return await crearCarpeta(
        command.payload?.path
    );

        case "RENAME_FILE":

    return await renombrar(
        command.payload?.oldPath,
        command.payload?.newPath
    );

        case "DELETE_FILE":

    return await eliminar(
        command.payload?.path
    );

        case "MOVE_FILE":

    return await mover(
        command.payload?.sourcePath,
        command.payload?.destinationPath
    );

        case "GET_TECHNOLOGY_DISCOVERY": {

    const [
        operatingSystem,
        technologies
    ] = await Promise.all([
        obtenerSistemaOperativo(),
        descubrirTecnologias()
    ]);

    return {
        operatingSystem,
        technologies
    };

}

        case "REBOOT_SERVER":

    return await reiniciarServidor();

        case "UPDATE_AGENT":

    return await actualizarAgente(
        command.payload
    );

        case "PREPARE_SERVER":

    return await ejecutarPasoPreparacion(
        command.payload?.step,
        {
            reportEvent:
                contexto.reportEvent
        }
    );

        case "APP_DEPLOY":

    return await deployApplication(
        command.payload || {},
        contexto.reportEvent
    );

        case "APP_GENERATE_DEPLOY_KEY":

    return await generateDeployKey(
        command.payload || {}
    );

        case "APP_PREPARE_ZIP_UPLOAD":

    return await prepareZipUpload(
        command.payload || {}
    );

        case "APP_ROUTE":

    return await caddy.applyRoute(
        command.payload || {},
        {
            reportEvent:
                contexto.reportEvent
        }
    );

        case "APP_LOGS":
        case "APP_START":
        case "APP_STOP":
        case "APP_RESTART":
        case "APP_ROLLBACK":
        case "APP_REMOVE":

    return await runContainerCommand(
        command.payload || {},
        command.command_type,
        contexto.reportEvent,
        contexto
    );

        case "DB_CREATE":

    return await databaseService.createDatabase(
        command.payload || {},
        contexto.reportEvent
    );

        case "DB_START":
        case "DB_STOP":
        case "DB_RESTART":

    return await databaseService.databaseAction(
        command.payload || {},
        command.command_type,
        contexto.reportEvent
    );

        case "DB_REMOVE":

    return await databaseService.removeDatabase(
        command.payload || {},
        contexto.reportEvent
    );

        case "DB_BACKUP":

    return await databaseService.backupDatabase(
        command.payload || {},
        contexto.reportEvent
    );

        case "DB_RESTORE":

    return await databaseService.restoreDatabase(
        command.payload || {},
        contexto.reportEvent
    );

        case "DB_CONNECT_APPLICATION":

    return await databaseService.connectApplication(
        command.payload || {},
        contexto.reportEvent
    );

        case "DB_DISCONNECT_APPLICATION":

    return await databaseService.disconnectApplication(
        command.payload || {},
        contexto.reportEvent
    );

        case "DECOMMISSION":

    /**
     * No se sale aquí: el sondeo debe reportar el resultado y
     * solo después borrar credenciales y terminar. Si no, el
     * backend dejaría el comando IN_PROGRESS para siempre.
     */
    return {
        success: true,
        decommission: true
    };

        case "DOWNLOAD_STREAM":

    return await streamDownload(
        command.payload?.transferId,
        command.payload?.filePath
    );

        case "UPLOAD_STREAM":
    return await streamUpload(
        command.payload?.transferId,
        command.payload?.filePath
    );

        case "SEARCH_FILES":

    return await buscarArchivos(
        command.payload?.rootPath,
        command.payload?.query,
        command.payload?.limit
    );

        default:

            throw new Error(
                `Comando no soportado: ${command.command_type}`
            );

    }

}

module.exports = {
    executeCommand
};