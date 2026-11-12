const path = require("path");

const agentUpdateService =
    require("../services/agent-update.service");

async function getUpdateState(
    req,
    res
) {

    try {

        const estado =
            await agentUpdateService
                .getUpdateState(
                    req.user.id,
                    req.params.id
                );

        return res.json({
            success: true,
            ...estado
        });

    } catch (error) {

        return res
            .status(error.statusCode || 500)
            .json({
                success: false,
                message: error.message
            });

    }

}

async function requestUpdate(
    req,
    res
) {

    try {

        const resultado =
            await agentUpdateService
                .requestUpdate(
                    req.user.id,
                    req.params.id,
                    {
                        version:
                            req.body?.version,
                        rollback:
                            req.body?.rollback === true
                    }
                );

        return res.status(201).json({
            success: true,
            ...resultado
        });

    } catch (error) {

        return res
            .status(error.statusCode || 500)
            .json({
                success: false,
                message: error.message
            });

    }

}

function downloadRelease(
    req,
    res
) {

    const archivo =
        agentUpdateService
            .resolveReleaseFile(
                req.params.file
            );

    if (!archivo) {

        return res.status(404).json({
            success: false,
            message: "Paquete no encontrado"
        });

    }

    res.setHeader(
        "Content-Type",
        "application/gzip"
    );

    res.setHeader(
        "Content-Disposition",
        `attachment; filename="${path.basename(archivo)}"`
    );

    return res.sendFile(archivo);

}

module.exports = {
    getUpdateState,
    requestUpdate,
    downloadRelease
};
