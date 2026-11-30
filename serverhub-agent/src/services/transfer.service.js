const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const http = require("../utils/http");
const {
    Transform
} = require("stream");

const {
    pipeline
} = require(
    "stream/promises"
);

const {
    loadCredentials
} = require(
    "./credentials.service"
);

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
    resolveSafePath
} = require(
    "../utils/path-safety"
);
const {
    assertApplicationZipUploadPath
} = require(
    "../utils/application-zip.util"
);
const MAX_ZIP_UPLOAD_BYTES =
    100 * 1024 * 1024;

function createZipUploadSizeLimiter(
    maxBytes = MAX_ZIP_UPLOAD_BYTES
) {
    let bytesReceived = 0;

    return new Transform({
        transform(
            chunk,
            encoding,
            callback
        ) {
            bytesReceived +=
                chunk.length;

            if (bytesReceived > maxBytes) {
                callback(
                    new Error(
                        "El archivo ZIP supera el límite de 100 MiB"
                    )
                );
                return;
            }

            callback(null, chunk);
        }
    });
}

async function streamDownload(
    transferId,
    filePath
) {

    return new Promise(
        async (
            resolve,
            reject
        ) => {

            try {

                const safePath =
                    await resolveSafePath(
                        filePath
                    );

                const stream =
                    fs.createReadStream(
                        safePath
                    );

                const credentials =
                    loadCredentials();

                const timestamp =
                    Date.now();

                const nonce =
                    generarNonce();

                const firma =
                    generarFirmaPeticion({
                        method: "POST",
                        path:
                            `/api/transfers/stream/${transferId}`,
                        timestamp,
                        nonce,
                        secret:
                            credentials.agentSecret
                    });

                const response =
                    await http.post(
                        `/api/transfers/stream/${transferId}`,
                        stream,
                        {
                            headers: {
                                "Content-Type":
                                    "application/octet-stream",

                                "X-Agent-Token":
                                    credentials.agentToken,

                                "X-Agent-Timestamp":
                                    String(timestamp),

                                "X-Agent-Nonce":
                                    nonce,

                                "X-Agent-Signature":
                                    firma
                            },
                            timeout: 0
                        }
                    );

                resolve({
                    success: true,
                    transferId
                });

            } catch (error) {

                reject(error);

            }

        }
    );

}

async function streamUpload(
    transferId,
    filePath
) {

    if (
        !transferId ||
        typeof transferId !== "string"
    ) {
        throw new Error(
            "Transfer ID requerido"
        );
    }

    if (
        !filePath ||
        typeof filePath !== "string"
    ) {
        throw new Error(
            "Ruta de destino requerida"
        );
    }

    const applicationId =
        assertApplicationZipUploadPath(
            filePath
        );
    const safePath =
        await resolveSafePath(
            filePath,
            { allowMissingLeaf: true }
        );

    const credentials =
        loadCredentials();

    if (
        !credentials.agentToken
    ) {
        throw new Error(
            "Agent Token no disponible"
        );
    }

    const timestamp =
        Date.now();

    const nonce =
        generarNonce();

    const firma =
        generarFirmaPeticion({
            method: "POST",
            path:
                `/api/transfers/upload-stream/${transferId}`,
            timestamp,
            nonce,
            secret: credentials.agentSecret
        });

    const response =
        await http.post(
            `/api/transfers/upload-stream/${transferId}`,
            null,
            {
                headers: {
                    "X-Agent-Token":
                        credentials.agentToken,

                    "X-Agent-Timestamp":
                        String(timestamp),

                    "X-Agent-Nonce":
                        nonce,

                    "X-Agent-Signature":
                        firma,

                    "Accept":
                        "application/octet-stream"
                },

                responseType:
                    "stream",

                timeout:
                    0
            }
        );

    const temporaryPath =
        applicationId
            ? path.join(
                path.dirname(safePath),
                `.source-${crypto.randomUUID()}.upload`
            )
            : safePath;
    const fileStream =
        fs.createWriteStream(
            temporaryPath,
            applicationId
                ? {
                    flags: "wx",
                    mode: 0o600
                }
                : undefined
        );
    const sizeLimiter =
        applicationId
            ? createZipUploadSizeLimiter()
            : null;

    try {
        if (sizeLimiter) {
            await pipeline(
                response.data,
                sizeLimiter,
                fileStream
            );
            fs.renameSync(
                temporaryPath,
                safePath
            );
            fs.chmodSync(
                safePath,
                0o600
            );
        } else {
            await pipeline(
                response.data,
                fileStream
            );
        }

    } catch (error) {

        if (
            response.data &&
            !response.data.destroyed
        ) {
            response.data.destroy(
                error
            );
        }

        if (
            !fileStream.destroyed
        ) {
            fileStream.destroy(
                error
            );
        }

        if (applicationId) {
            fs.rmSync(
                temporaryPath,
                { force: true }
            );
        }

        throw error;
    }

    return {
        success: true,
        transferId,
        filePath: safePath,
        bytesWritten:
            fileStream.bytesWritten
    };
}

module.exports = {
    streamDownload,
    streamUpload,
    createZipUploadSizeLimiter,
    MAX_ZIP_UPLOAD_BYTES
};