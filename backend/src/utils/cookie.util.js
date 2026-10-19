const {
    COOKIE_SECURE,
    COOKIE_SAMESITE
} = require("../config/env");

const ACCESS_COOKIE_NAME =
    "sh_at";

const REFRESH_COOKIE_NAME =
    "sh_rt";

const CSRF_COOKIE_NAME =
    "sh_csrf";

const CSRF_HEADER_NAME =
    "X-CSRF-Token";

const ACCESS_TOKEN_TTL_MS =
    15 * 60 * 1000;

const REFRESH_TOKEN_TTL_MS =
    30 * 24 * 60 * 60 * 1000;

/**
 * `path` y `sameSite` van en todas: al borrar una cookie el
 * navegador solo la elimina si coinciden los atributos con los
 * que se creo.
 */
function opcionesBase() {

    return {
        path: "/",
        sameSite: COOKIE_SAMESITE,
        secure: COOKIE_SECURE
    };

}

function opcionesAccessToken() {

    return {
        ...opcionesBase(),
        httpOnly: true,
        maxAge: ACCESS_TOKEN_TTL_MS
    };

}

function opcionesRefreshToken() {

    return {
        ...opcionesBase(),
        httpOnly: true,
        maxAge: REFRESH_TOKEN_TTL_MS
    };

}

/**
 * El token CSRF no es un secreto: el frontend debe poder
 * leerlo para reenviarlo en la cabecera. Por eso no es
 * httpOnly.
 */
function opcionesCsrfToken() {

    return {
        ...opcionesBase(),
        httpOnly: false,
        maxAge: REFRESH_TOKEN_TTL_MS
    };

}

function opcionesBorrarCookie() {

    return opcionesBase();

}

function setAccessCookie(res, token) {

    res.cookie(
        ACCESS_COOKIE_NAME,
        token,
        opcionesAccessToken()
    );

}

function setRefreshCookie(res, token) {

    res.cookie(
        REFRESH_COOKIE_NAME,
        token,
        opcionesRefreshToken()
    );

}

function clearAuthCookies(res) {

    res.clearCookie(
        ACCESS_COOKIE_NAME,
        opcionesBorrarCookie()
    );

    res.clearCookie(
        REFRESH_COOKIE_NAME,
        opcionesBorrarCookie()
    );

}

module.exports = {
    ACCESS_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    ACCESS_TOKEN_TTL_MS,
    REFRESH_TOKEN_TTL_MS,
    opcionesAccessToken,
    opcionesRefreshToken,
    opcionesCsrfToken,
    opcionesBorrarCookie,
    setAccessCookie,
    setRefreshCookie,
    clearAuthCookies
};
