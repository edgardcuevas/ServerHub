const axios = require("axios");
const config = require("../config/config.json");
const logger = require("../utils/logger");
const {
    generarFirmaPeticion
} = require("../utils/signature");
const {
    generarNonce
} = require(
    "../utils/nonce"
);
const {
    decommissionAgent
} = require(
    "./decommission.service"
);

const {
    loadCredentials
} = require(
    "./credentials.service"
);

const {
    getRenovacionEnCurso
} = require(
    "./token-refresh.service"
);

function describirError(error) {

    return typeof error.response?.data === "object"
        ? JSON.stringify(error.response.data)
        : error.response?.data || error.message;

}

function esTokenInvalido(error) {

    return (
        error.response?.status === 401 ||
        error.response?.data?.message ===
            "Agent token inválido"
    );

}

async function enviarHeartbeatCon(
    credentials
) {

    const payload = {
        timestamp: Date.now(),
        nonce: generarNonce()
    };

    const firma = generarFirmaPeticion({
        method: "POST",
        path: "/api/agent/heartbeat",
        timestamp: payload.timestamp,
        nonce: payload.nonce,
        secret: credentials.agentSecret
    });

    await axios.post(
        `${config.apiUrl}/api/agent/heartbeat`,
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

}

/**
 * Un 401 no siempre significa baja: si el refresh preventivo
 * rota el token mientras el heartbeat va en vuelo, el heartbeat
 * lleva el token viejo. En ese caso se espera la renovación y se
 * reintenta una vez con las credenciales actuales.
 */
async function enviarHeartbeat() {

    let credentials;

    try {

        credentials =
            loadCredentials();

        await enviarHeartbeatCon(
            credentials
        );

        logger.info("💓 Heartbeat enviado");
        return;

    } catch (error) {

        logger.error(
            `❌ Error enviando heartbeat: ${describirError(error)}`
        );

        if (!esTokenInvalido(error)) {
            return;
        }

    }

    const renovacion =
        getRenovacionEnCurso();

    if (renovacion) {

        try {

            await renovacion;

        } catch (error) {

            logger.error(
                `❌ Error renovando el token: ${describirError(error)}`
            );

            /**
             * Si la renovación falló por red, no hay baja:
             * el próximo heartbeat lo intentará de nuevo.
             */
            if (!esTokenInvalido(error)) {
                return;
            }

        }

    }

    let actuales;

    try {

        actuales =
            loadCredentials();

    } catch (error) {

        logger.error(
            `❌ No se pudieron leer las credenciales: ${describirError(error)}`
        );

        return;

    }

    if (
        !actuales.agentToken ||
        actuales.agentToken ===
            credentials?.agentToken
    ) {

        logger.error(
            "❌ El token del agente ya no es válido"
        );

        decommissionAgent();
        return;

    }

    try {

        await enviarHeartbeatCon(
            actuales
        );

        logger.info(
            "💓 Heartbeat enviado tras renovar el token"
        );

    } catch (error) {

        logger.error(
            `❌ Error enviando heartbeat tras renovar: ${describirError(error)}`
        );

        if (esTokenInvalido(error)) {

            logger.error(
                "❌ El token renovado tampoco es válido"
            );

            decommissionAgent();

        }

    }

}

function iniciarHeartbeat() {

    const intervalo =
        config.heartbeatIntervalMs || 60000;

    enviarHeartbeat();

    setInterval(
        enviarHeartbeat,
        intervalo
    );

}

module.exports = {
    enviarHeartbeat,
    iniciarHeartbeat
};
