const path = require("path");

const {
    createTransfer,
    getTransfer,
    failTransfer
} = require(
    "../services/file-transfer.service"
);
const {
    createCommand
} = require(
    "../services/command.service"
);

const {
    registerTransfer,
    setTransferTimeout,
    removeTransfer
} = require(
    "../services/transfer-stream-registry.service"
);

const serverService =
    require(
        "../services/server.service"
    );

const logger = require("../utils/logger");


    const {
    registerUpload,
    setUploadTimeout,
    removeUpload
} = require(
    "../services/upload-stream-registry.service"
);



async function createDownloadTransfer(
    req,
    res
) {
    try {
        const {
            filePath
        } = req.body;

        const fileName =
    filePath.includes("\\")
        ? path.win32.basename(filePath)
        : path.posix.basename(filePath);

        const transfer =
            await createTransfer(
                req.user.id,
                req.params.id,
                "DOWNLOAD",
                fileName,
                filePath
            );

        res.status(201).json({
            success: true,
            transferId:
                transfer.transfer_id,
            status:
                transfer.status
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message:
                error.message
        });
    }
}


async function downloadTransfer(
    req,
    res
) {
    const transfer =
        req.transfer;

    let registered = false;

    try {
        res.setHeader(
            "Content-Type",
            "application/octet-stream"
        );

       const safeFileName =
    transfer.file_name
        .replace(/[\r\n"]/g, "_");

const encodedFileName =
    encodeURIComponent(
        transfer.file_name
    );

res.setHeader(
    "Content-Disposition",
    `attachment; filename="${safeFileName}"; filename*=UTF-8''${encodedFileName}`
);

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        res.setHeader(
            "X-Content-Type-Options",
            "nosniff"
        );

        const wasRegistered =
            registerTransfer(
                transfer.transfer_id,
                res
            );

        if (!wasRegistered) {
            return res.status(409).json({
                success: false,
                message:
                    "Esta transferencia ya está siendo descargada"
            });
        }

        registered = true;

        /*
         * Si el cliente cierra la descarga,
         * eliminamos la referencia temporal.
         */
        res.on(
            "close",
            () => {
                removeTransfer(
                    transfer.transfer_id
                );
            }
        );

        /*
         * Este timeout espera únicamente que
         * el agente comience a enviar el stream.
         *
         * No limita la duración total
         * de la descarga.
         */
        const agentTimeout =
            setTimeout(
                async () => {
                    removeTransfer(
                        transfer.transfer_id
                    );

                    try {
                        await failTransfer(
                            transfer.transfer_id,
                            "El agente no inició el stream dentro del tiempo permitido"
                        );
                    } catch (databaseError) {
                        logger.error(
                            "No se pudo marcar la transferencia como fallida",
                            {
                                error:
                                    databaseError.message
                            }
                        );
                    }

                    if (!res.headersSent) {
                        res.removeHeader(
                            "Content-Disposition"
                        );

                        res.removeHeader(
                            "X-Content-Type-Options"
                        );

                        return res.status(504).json({
                            success: false,
                            message:
                                "El agente no respondió a tiempo"
                        });
                    }

                    if (!res.destroyed) {
                        res.destroy();
                    }
                },
                30000
            );

        const timeoutSaved =
            setTransferTimeout(
                transfer.transfer_id,
                agentTimeout
            );

        if (!timeoutSaved) {
            clearTimeout(
                agentTimeout
            );

            throw new Error(
                "No se pudo configurar el timeout de la transferencia"
            );
        }

        /*
         * La conexión del cliente ya está registrada
         * y el timeout ya está activo.
         *
         * Ahora sí se crea el comando del agente.
         */
        const agent =
            await serverService
                .getServerAgent(
                    req.user.id,
                    transfer.server_id
                );

        await createCommand(
            agent.id,
            "DOWNLOAD_STREAM",
            {
                transferId:
                    transfer.transfer_id,

                filePath:
                    transfer.file_path
            }
        );
    } catch (error) {
        if (registered) {
            removeTransfer(
                transfer.transfer_id
            );
        }

        try {
            await failTransfer(
                transfer.transfer_id,
                error.message
            );
        } catch (databaseError) {
            logger.error(
                "No se pudo marcar la transferencia como fallida",
                {
                    error:
                        databaseError.message
                }
            );
        }

        if (!res.headersSent) {
            res.removeHeader(
                "Content-Disposition"
            );

            res.removeHeader(
                "X-Content-Type-Options"
            );

            return res.status(500).json({
                success: false,
                message:
                    error.message
            });
        }

        if (!res.destroyed) {
            res.destroy();
        }
    }
}

async function createUploadTransfer(
    req,
    res
) {
    try {

        const {
            filePath
        } = req.body;

        const fileName =
            filePath.includes("\\")
                ? path.win32.basename(
                    filePath
                )
                : path.posix.basename(
                    filePath
                );

        const transfer =
            await createTransfer(
                req.user.id,
                req.params.id,
                "UPLOAD",
                fileName,
                filePath
            );

        res.status(201).json({
            success: true,
            transferId:
                transfer.transfer_id,
            status:
                transfer.status
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message:
                error.message
        });

    }
}

async function uploadTransfer(
    req,
    res
) {
    const transfer =
        req.transfer;

    let registered =
        false;

    try {
        const wasRegistered =
    registerUpload(
        transfer.transfer_id,
        req,
        res
    );

        if (!wasRegistered) {
            return res.status(409).json({
                success: false,
                message:
                    "Esta transferencia ya está en progreso"
            });
        }

        registered = true;

        req.once(
    "aborted",
    () => {
        removeUpload(
            transfer.transfer_id
        );
    }
);

res.once(
    "close",
    () => {
        if (!res.writableEnded) {
            removeUpload(
                transfer.transfer_id
            );
        }
    }
);

        const uploadTimeout =
            setTimeout(
                () => {
                    removeUpload(
                        transfer.transfer_id
                    );
                },
                30000
            );

        const timeoutSaved =
            setUploadTimeout(
                transfer.transfer_id,
                uploadTimeout
            );

        if (!timeoutSaved) {
            clearTimeout(
                uploadTimeout
            );

            throw new Error(
                "No se pudo configurar el timeout de la transferencia"
            );
        }

        const agent =
            await serverService
                .getServerAgent(
                    req.user.id,
                    transfer.server_id
                );

        await createCommand(
            agent.id,
            "UPLOAD_STREAM",
            {
                transferId:
                    transfer.transfer_id,

                filePath:
                    transfer.file_path
            }
        );
    } catch (error) {
        if (registered) {
            removeUpload(
                transfer.transfer_id
            );
        }

        if (!res.headersSent) {
            return res.status(500).json({
                success: false,
                message:
                    error.message
            });
        }

        if (!res.destroyed) {
            res.destroy();
        }
    }
}

module.exports = {
    createDownloadTransfer,
    downloadTransfer,
    createUploadTransfer,
    uploadTransfer,

};
