const commandService =
    require("../services/command.service");

const pool =
    require("../config/db");


const {
    getUploadResponse,
    removeUpload
} = require(
    "../services/upload-stream-registry.service"
);


const {
    completeTransfer,
    failTransfer,
    updateTransferProgress
} = require(
    "../services/file-transfer.service"
);

const agentUpdateService =
    require(
        "../services/agent-update.service"
    );

const serverPreparationService =
    require(
        "../services/server-preparation.service"
    );
const applicationService =
    require(
        "../services/application.service"
    );
const databaseService =
    require(
        "../services/database.service"
    );

async function getPendingCommand(
    req,
    res
) {

    try {

        const command =
            await commandService
                .getPendingCommand(
                    req.agent.id
                );

        res.json({
            success: true,
            command
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }

}

async function completeCommand(
    req,
    res
) {

    try {

        const command =
            await commandService
                .completeCommand(
                    req.body.commandId,
                    req.body.result,
                    req.body.status ||
                        "COMPLETED"
                );

        if (
            command &&
            command.command_type ===
                "UPDATE_AGENT"
        ) {

            await agentUpdateService
                .markUpdateStarted(
                    command.id,
                    command.result,
                    command.status
                );

        }

        if (
            command &&
            command.command_type ===
                "PREPARE_SERVER"
        ) {

            await serverPreparationService
                .handleCommandCompletion(
                    command
                );

        }

        if (
            command &&
            [
                "APP_DEPLOY",
                "APP_START",
                "APP_STOP",
                "APP_RESTART",
                "APP_ROLLBACK",
                "APP_REMOVE"
            ].includes(command.command_type)
        ) {
            await applicationService
                .handleCommandCompletion(
                    command
                );
        }

        if (
            command &&
            command.command_type.startsWith("DB_")
        ) {
            await databaseService
                .handleCommandCompletion(
                    command
                );
        }

        if (
            command &&
            command.command_type ===
                "UPLOAD_STREAM"
        ) {

            const transferId =
                command.payload
                    ?.transferId;

            if (transferId) {

                const uploadResponse =
                    getUploadResponse(
                        transferId
                    );

                if (
                    command.status ===
                        "COMPLETED"
                ) {

                    const bytesWritten =
                        command.result
                            ?.bytesWritten;

                    if (
                        Number.isSafeInteger(
                            bytesWritten
                        ) &&
                        bytesWritten >= 0
                    ) {

                        await updateTransferProgress(
                            transferId,
                            bytesWritten
                        );

                    }

                    await completeTransfer(
                        transferId
                    );

                    await applicationService
                        .handleZipUploadCompletion(
                            command
                        );

                    removeUpload(
                        transferId
                    );

                    if (
                        uploadResponse &&
                        !uploadResponse.writableEnded &&
                        !uploadResponse.destroyed
                    ) {

                        uploadResponse
                            .status(200)
                            .json({
                                success: true,
                                message:
                                    "Archivo subido correctamente",
                                transferId,
                                bytesWritten:
                                    Number.isSafeInteger(
                                        bytesWritten
                                    )
                                        ? bytesWritten
                                        : null
                            });

                    }

                } else {

                    const errorMessage =
                        command.result
                            ?.message ||
                        "El agente no pudo completar la subida";

                    await failTransfer(
                        transferId,
                        errorMessage
                    );

                    removeUpload(
                        transferId
                    );

                    if (
                        uploadResponse &&
                        !uploadResponse.writableEnded &&
                        !uploadResponse.destroyed
                    ) {

                        uploadResponse
                            .status(500)
                            .json({
                                success: false,
                                message:
                                    errorMessage,
                                transferId
                            });

                    }

                }

            }

        }

        return res.json({
            success: true,
            command
        });

    } catch (error) {

        return res.status(500).json({
            success: false,
            message: error.message
        });

    }

}


async function downloadCommandFile(
    req,
    res
) {

    try {

        const result =
            await pool.query(
                `
                SELECT ac.result
                FROM agent_commands ac
                JOIN agents a ON a.id = ac.agent_id
                JOIN servers s ON s.id = a.server_id
                WHERE ac.id = $1
                AND ac.status = 'COMPLETED'
                AND s.user_id = $2
                `,
                [req.params.id, req.user.id]
            );

        const command =
            result.rows[0];

        if (
            !command ||
            !command.result
        ) {

            return res.status(404).json({
                success: false,
                message:
                    "Archivo no encontrado"
            });

        }

        const {
            fileName,
            content
        } = command.result;

        const buffer =
            Buffer.from(
                content,
                "base64"
            );

        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${fileName}"`
        );

        res.send(buffer);

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }

}

async function getPendingCommands(
    req,
    res
) {

    try {

        const commands =
            await commandService
                .getPendingCommands(
                    req.agent.id
                );

        res.json({
            success: true,
            commands
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }

}
module.exports = {
    getPendingCommand,
    completeCommand,
    downloadCommandFile,
    getPendingCommands
};