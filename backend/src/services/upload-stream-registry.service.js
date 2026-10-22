const {
    STREAM_REGISTRY_TTL_MS,
    STREAM_REGISTRY_SWEEP_MS
} = require("../config/env");

const {
    createStreamRegistry
} = require("./stream-registry.service");

/**
 * La entrada retiene la peticion del navegador y su respuesta
 * hasta que el agente termina. Al expirar se destruyen ambas:
 * si el cliente se fue, nadie va a leer ni a escribir.
 */
const registry =
    createStreamRegistry({
        ttlMs:
            STREAM_REGISTRY_TTL_MS,
        sweepIntervalMs:
            STREAM_REGISTRY_SWEEP_MS,
        onExpire: ({
            request,
            response
        }) => {

            if (
                request &&
                !request.destroyed
            ) {

                request.destroy();

            }

            if (
                response &&
                !response.destroyed &&
                !response.writableEnded
            ) {

                response.destroy();

            }

        }
    });

function registerUpload(
    transferId,
    request,
    response
) {

    return registry.register(
        transferId,
        {
            request,
            response
        }
    );

}

function getUploadRequest(
    transferId
) {

    const entry =
        registry.get(transferId);

    return entry
        ? entry.request
        : null;

}

function getUploadResponse(
    transferId
) {

    const entry =
        registry.get(transferId);

    return entry
        ? entry.response
        : null;

}

function setUploadTimeout(
    transferId,
    timeout
) {

    return registry.setEntryTimeout(
        transferId,
        timeout
    );

}

function markUploadStarted(
    transferId
) {

    return registry.markStarted(
        transferId
    );

}

function touchUpload(
    transferId
) {

    return registry.touch(transferId);

}

function removeUpload(
    transferId
) {

    return registry.remove(transferId);

}

module.exports = {
    registerUpload,
    getUploadRequest,
    getUploadResponse,
    setUploadTimeout,
    markUploadStarted,
    touchUpload,
    removeUpload,
    registry
};
