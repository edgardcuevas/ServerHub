const crypto = require("crypto");

const SIGNATURE_PATTERN = /^[a-fA-F0-9]{64}$/;
const NONCE_PATTERN = /^[a-fA-F0-9]{32}$/;
const MAX_CLOCK_SKEW_MS = 30000;

function firmar(secret, payload) {

    return crypto
        .createHmac("sha256", secret)
        .update(payload)
        .digest("hex");

}

/**
 * La firma cubre metodo y ruta, no solo el cuerpo. Sin ellos,
 * una firma valida servia en cualquier endpoint dentro de la
 * ventana de 30 segundos.
 */
function payloadDeFirma({
    method,
    path,
    timestamp,
    nonce
}) {

    return [
        String(method).toUpperCase(),
        path,
        String(timestamp),
        String(nonce)
    ].join("\n");

}

function firmarPeticion({
    secret,
    method,
    path,
    timestamp,
    nonce
}) {

    return firmar(
        secret,
        payloadDeFirma({
            method,
            path,
            timestamp,
            nonce
        })
    );

}

/**
 * Formato anterior, solo temporal para migrar agentes
 * desplegados. No cubre metodo ni ruta.
 */
function firmarCuerpoLegacy({
    secret,
    body
}) {

    return firmar(
        secret,
        JSON.stringify(body)
    );

}

function firmaValida(signature) {

    return (
        typeof signature === "string" &&
        SIGNATURE_PATTERN.test(signature)
    );

}

function nonceValido(nonce) {

    return (
        typeof nonce === "string" &&
        NONCE_PATTERN.test(nonce)
    );

}

function timestampValido(timestamp) {

    return (
        Number.isInteger(timestamp) &&
        timestamp > 0
    );

}

function dentroDeVentana(timestamp) {

    return (
        Math.abs(
            Date.now() - timestamp
        ) <= MAX_CLOCK_SKEW_MS
    );

}

function coincide(
    firmaRecibida,
    firmaEsperada
) {

    if (!firmaValida(firmaRecibida)) {
        return false;
    }

    const recibida =
        Buffer.from(firmaRecibida, "hex");

    const esperada =
        Buffer.from(firmaEsperada, "hex");

    if (
        recibida.length !==
        esperada.length
    ) {
        return false;
    }

    return crypto.timingSafeEqual(
        recibida,
        esperada
    );

}

module.exports = {
    MAX_CLOCK_SKEW_MS,
    payloadDeFirma,
    firmarPeticion,
    firmarCuerpoLegacy,
    firmaValida,
    nonceValido,
    timestampValido,
    dentroDeVentana,
    coincide
};
