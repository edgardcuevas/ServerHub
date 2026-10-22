const {
    STREAM_REGISTRY_TTL_MS,
    STREAM_REGISTRY_SWEEP_MS
} = require("../config/env");

const {
    createStreamRegistry
} = require("./stream-registry.service");

/**
 * La entrada guarda la respuesta del navegador, no el socket del
 * agente. Al expirar se destruye para no dejar una descarga
 * colgada esperando a un agente que no volvera.
 */
const registry =
    createStreamRegistry({
        ttlMs:
            STREAM_REGISTRY_TTL_MS,
        sweepIntervalMs:
            STREAM_REGISTRY_SWEEP_MS,
        onExpire: ({
            response
        }) => {

            if (
                response &&
                !response.destroyed &&
                !response.writableEnded
            ) {

                response.destroy();

            }

        }
    });

function registerTransfer(
    transferId,
    response
) {

    return registry.register(
        transferId,
        { response }
    );

}

function getTransferResponse(
    transferId
) {

    const entry =
        registry.get(transferId);

    return entry
        ? entry.response
        : null;

}

function setTransferTimeout(
    transferId,
    timeout
) {

    return registry.setEntryTimeout(
        transferId,
        timeout
    );

}

function markStreamStarted(
    transferId
) {

    return registry.markStarted(
        transferId,
        { rejectRestart: false }
    );

}

function hasStreamStarted(
    transferId
) {

    return registry.isStarted(
        transferId
    );

}

function touchTransfer(
    transferId
) {

    return registry.touch(transferId);

}

function removeTransfer(
    transferId
) {

    return registry.remove(transferId);

}

module.exports = {
    registerTransfer,
    getTransferResponse,
    setTransferTimeout,
    markStreamStarted,
    hasStreamStarted,
    touchTransfer,
    removeTransfer,
    registry
};
