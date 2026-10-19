const crypto = require("crypto");

const {
    ACCESS_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    opcionesCsrfToken,
    opcionesBorrarCookie
} = require("../utils/cookie.util");

const SAFE_METHODS =
    new Set([
        "GET",
        "HEAD",
        "OPTIONS"
    ]);

const INVALID_CSRF_MESSAGE =
    "Solicitud no válida";

function generateCsrfToken() {

    return crypto.randomBytes(32)
        .toString("hex");

}

function setCsrfCookie(res, token) {

    res.cookie(
        CSRF_COOKIE_NAME,
        token,
        opcionesCsrfToken()
    );

}

function clearCsrfCookie(res) {

    res.clearCookie(
        CSRF_COOKIE_NAME,
        opcionesBorrarCookie()
    );

}

function tokensIguales(a, b) {

    if (
        typeof a !== "string" ||
        typeof b !== "string"
    ) {

        return false;

    }

    const izquierda =
        Buffer.from(a);

    const derecha =
        Buffer.from(b);

    return (
        izquierda.length ===
            derecha.length &&
        crypto.timingSafeEqual(
            izquierda,
            derecha
        )
    );

}

/**
 * Double-submit: la cookie CSRF la envia el navegador sola y
 * el token de la cabecera solo lo conoce el frontend. Un
 * formulario de otro sitio puede enviar la cookie, pero no
 * leerla ni copiar el valor en la cabecera.
 *
 * Solo se exige cuando hay cookie de sesion: una peticion con
 * `Authorization` no es CSRF-able, y los clientes de API
 * existentes siguen funcionando sin cambios.
 */
function csrfProtection(req, res, next) {

    if (
        SAFE_METHODS.has(req.method)
    ) {

        return next();

    }

    const cookies =
        req.cookies || {};

    const usaCookies =
        Boolean(
            cookies[ACCESS_COOKIE_NAME] ||
            cookies[REFRESH_COOKIE_NAME]
        );

    if (!usaCookies) {
        return next();
    }

    const tokenCookie =
        cookies[CSRF_COOKIE_NAME];

    const tokenCabecera =
        req.get(CSRF_HEADER_NAME);

    if (
        !tokensIguales(
            tokenCookie,
            tokenCabecera
        )
    ) {

        return res.status(403).json({
            success: false,
            message:
                INVALID_CSRF_MESSAGE
        });

    }

    return next();

}

module.exports = {
    INVALID_CSRF_MESSAGE,
    generateCsrfToken,
    setCsrfCookie,
    clearCsrfCookie,
    csrfProtection
};
