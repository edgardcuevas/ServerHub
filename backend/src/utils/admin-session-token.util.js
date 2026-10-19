const {
    createTokenUtil
} = require("./token.util");

/**
 * Mensajes fijos: nunca incluyen el token ni el pepper.
 */
const INVALID_TOKEN_ERROR =
    "Token de sesión administrativa inválido";

const INVALID_CONFIG_ERROR =
    "Configuración de sesión administrativa inválida";

const {
    generateToken:
        generateAdminSessionToken,
    hashToken:
        hashAdminSessionToken
} = createTokenUtil({
    pepperEnvName:
        "ADMIN_SESSION_TOKEN_PEPPER",
    invalidTokenMessage:
        INVALID_TOKEN_ERROR,
    invalidConfigMessage:
        INVALID_CONFIG_ERROR
});

module.exports = {
    generateAdminSessionToken,
    hashAdminSessionToken
};
