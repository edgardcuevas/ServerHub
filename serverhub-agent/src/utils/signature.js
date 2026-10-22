const crypto = require("crypto");

/**
 * La firma cubre metodo y ruta ademas de timestamp y nonce.
 * Sin ellos, la firma de una peticion valia para cualquier otra
 * ruta durante la ventana de 30 segundos.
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

function generarFirmaPeticion({
    method,
    path,
    timestamp,
    nonce,
    secret
}) {

    return crypto
        .createHmac("sha256", secret)
        .update(
            payloadDeFirma({
                method,
                path,
                timestamp,
                nonce
            })
        )
        .digest("hex");

}

module.exports = {
    payloadDeFirma,
    generarFirmaPeticion
};
