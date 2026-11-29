const http = require("../utils/http");

const {
    obtenerInformacionSistema
} = require("./system.service");

const {
    saveCredentials
} = require("./credentials.service");

async function registerAgent(
    registrationKey
) {

    const config =
        require("../config/config.json");

    const sistema =
        obtenerInformacionSistema(
            config.version
        );

    const response = await http.post(
        "/api/agent/register",
        {
            registrationKey,
            version: config.version,
            hostname: sistema.hostname,
            operatingSystem: sistema.plataforma,
            architecture: sistema.arquitectura
        }
    );

    const agentToken =
        response.data.agentToken;

    const agentSecret =
        response.data.agentSecret;

    saveCredentials(
        agentToken,
        agentSecret
    );

    return response.data;
}

module.exports = {
    registerAgent
};