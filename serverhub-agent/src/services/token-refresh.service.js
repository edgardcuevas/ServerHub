const axios = require("axios");


const config = require("../config/config.json");
const logger = require("../utils/logger");
const { generarFirmaPeticion } = require("../utils/signature");
const { generarNonce } = require("../utils/nonce");
const {
    loadCredentials,
    saveCredentials
} = require("./credentials.service");


let renovacionEnCurso = null;

async function ejecutarRenovacion() {

    const credentials =
    loadCredentials();

    const payload = {
        timestamp: Date.now(),
        nonce: generarNonce()
    };

    const firma = generarFirmaPeticion({
        method: "POST",
        path: "/api/agent/refresh-token",
        timestamp: payload.timestamp,
        nonce: payload.nonce,
        secret: credentials.agentSecret
    });

    logger.info(
    "🔄 Iniciando renovación de token..."
);

    const response = await axios.post(
        `${config.apiUrl}/api/agent/refresh-token`,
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

        saveCredentials(
    response.data.agentToken,
    response.data.agentSecret
);

    logger.info(
        "🔄 Token renovado correctamente"
    );

    return response.data;

}

/**
 * Una sola renovación a la vez: dos llamadas concurrentes
 * compartirían el token viejo y la segunda recibiría 401.
 */
function renovarToken() {

    if (!renovacionEnCurso) {

        renovacionEnCurso =
            ejecutarRenovacion()
                .finally(() => {
                    renovacionEnCurso = null;
                });

    }

    return renovacionEnCurso;

}

function getRenovacionEnCurso() {

    return renovacionEnCurso;

}

module.exports = {
    renovarToken,
    getRenovacionEnCurso
};
