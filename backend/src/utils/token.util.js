const crypto = require("crypto");

/**
 * 64 hex, que es lo que produce randomBytes(32). Se acepta
 * mayuscula porque un cliente podria reenviarlo tal cual.
 */
const TOKEN_PATTERN =
    /^[a-fA-F0-9]{64}$/;

/**
 * Exige 64 caracteres hex, es decir 32 bytes de entropia.
 * Se elige una forma unica y comprobable: el pepper es hex
 * o no es pepper.
 */
const PEPPER_PATTERN =
    /^[a-fA-F0-9]{64,}$/;

const MIN_PEPPER_LENGTH =
    64;

function generarToken() {

    return crypto.randomBytes(32)
        .toString("hex");

}

/**
 * Fabrica una utilidad de tokens HMAC+pepper reutilizable.
 *
 * El pepper se lee en cada llamada, no al cargar el modulo:
 * asi un require temprano no fija el valor y las pruebas
 * pueden aislar peppers distintos.
 */
function crearUtilidadToken({
    pepperEnvName,
    invalidTokenMessage,
    invalidConfigMessage
}) {

    function leerPepper() {

        const pepper =
            process.env[pepperEnvName];

        if (
            typeof pepper !== "string" ||
            pepper.length < MIN_PEPPER_LENGTH ||
            !PEPPER_PATTERN.test(pepper)
        ) {

            throw new Error(
                invalidConfigMessage
            );

        }

        /**
         * Reutilizar el secreto de JWT haria que una
         * filtracion de uno permitiera derivar el otro.
         */
        if (
            pepper ===
            process.env.JWT_SECRET
        ) {

            throw new Error(
                invalidConfigMessage
            );

        }

        return pepper;

    }

    function hashearToken(token) {

        if (
            typeof token !== "string" ||
            !TOKEN_PATTERN.test(token)
        ) {

            throw new Error(
                invalidTokenMessage
            );

        }

        return crypto
            .createHmac(
                "sha256",
                leerPepper()
            )
            .update(token)
            .digest("hex");

    }

    return {
        generateToken: generarToken,
        hashToken: hashearToken
    };

}

module.exports = {
    createTokenUtil:
        crearUtilidadToken
};
