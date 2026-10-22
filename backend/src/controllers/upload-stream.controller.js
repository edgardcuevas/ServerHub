const {
    pipeline
} = require(
    "stream/promises"
);

const {
    getUploadRequest,
    removeUpload,
    markUploadStarted,
    touchUpload
} = require(
    "../services/upload-stream-registry.service"
);

const {
    getTransfer,
    startTransfer
} = require(
    "../services/file-transfer.service"
);

async function receiveUploadStream(
    req,
    res
) {
    const {
        transferId
    } = req.params;

    try {
        const transfer =
            await getTransfer(
                transferId
            );

        if (!transfer) {
            return res.status(404).json({
                success: false,
                message:
                    "Transferencia no encontrada"
            });
        }

        if (
            String(
                transfer.server_id
            ) !==
            String(
                req.agent.server_id
            )
        ) {
            return res.status(403).json({
                success: false,
                message:
                    "El agente no pertenece a esta transferencia"
            });
        }

        const uploadRequest =
            getUploadRequest(
                transferId
            );

        if (!uploadRequest) {
            return res.status(404).json({
                success: false,
                message:
                    "Transferencia no encontrada"
            });
        }

        const started =
            markUploadStarted(
                transferId
            );

        if (!started) {
    return res.status(409).json({
        success: false,
        message:
            "La transferencia ya está siendo procesada"
    });
}

await startTransfer(
    transferId
);

res.status(200);

        res.setHeader(
            "Content-Type",
            uploadRequest.headers[
                "content-type"
            ] ||
            "application/octet-stream"
        );

        const contentLength =
            uploadRequest.headers[
                "content-length"
            ];

        if (contentLength) {
            res.setHeader(
                "Content-Length",
                contentLength
            );
        }

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        /* Un stream activo no debe expirar por TTL. */
        uploadRequest.on(
            "data",
            () => touchUpload(transferId)
        );

        await pipeline(
    uploadRequest,
    res
);
    } catch (error) {
        removeUpload(
            transferId
        );

        if (!res.headersSent) {
            return res.status(500).json({
                success: false,
                message:
                    "No se pudo transmitir el archivo"
            });
        }

        if (!res.destroyed) {
            res.destroy(
                error
            );
        }
    }
}

module.exports = {
    receiveUploadStream
};