const authService = require("../services/auth.service");

const {
    REFRESH_COOKIE_NAME,
    setAccessCookie,
    setRefreshCookie,
    clearAuthCookies
} = require("../utils/cookie.util");

const {
    issueRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken
} = require(
    "../services/refresh-token.service"
);

const {
    generateCsrfToken,
    setCsrfCookie,
    clearCsrfCookie
} = require(
    "../middlewares/csrf.middleware"
);

const INVALID_REFRESH_MESSAGE =
    "Refresh token inválido";

const INTERNAL_ERROR_MESSAGE =
    "Error interno";

function abrirSesion(
    res,
    accessToken,
    refreshToken
) {

    setAccessCookie(res, accessToken);
    setRefreshCookie(res, refreshToken);

    const csrfToken =
        generateCsrfToken();

    setCsrfCookie(res, csrfToken);

    return csrfToken;

}

async function register(req, res) {
    try {
        const user = await authService.register(req.body);

        res.status(201).json({
            success: true,
            user
        });

    } catch (error) {

        res.status(400).json({
            success: false,
            message: error.message
        });

    }
}

async function login(req, res) {
    try {

        const result =
            await authService.login(
                req.body
            );

        const refresh =
            await issueRefreshToken(
                result.user.id
            );

        const csrfToken =
            abrirSesion(
                res,
                result.token,
                refresh.token
            );

        /**
         * El token no va en el cuerpo: viaja en la cookie
         * httpOnly. El CSRF si, para clientes en otro origen
         * que no pueden leer la cookie.
         */
        res.status(200).json({
            success: true,
            user: result.user,
            csrfToken
        });

    } catch (error) {

        res.status(401).json({
            success: false,
            message: error.message
        });

    }
}

async function refresh(req, res) {
    try {

        const raw =
            req.cookies?.[
                REFRESH_COOKIE_NAME
            ];

        if (!raw) {

            return res.status(401).json({
                success: false,
                message:
                    INVALID_REFRESH_MESSAGE
            });

        }

        const rotated =
            await rotateRefreshToken(
                raw
            );

        const user =
            await authService.getUserById(
                rotated.userId
            );

        if (!user) {

            const error =
                new Error(
                    INVALID_REFRESH_MESSAGE
                );

            error.statusCode = 401;

            throw error;

        }

        const csrfToken =
            abrirSesion(
                res,
                authService.signAccessToken(
                    user
                ),
                rotated.token
            );

        res.status(200).json({
            success: true,
            user,
            csrfToken
        });

    } catch (error) {

        const esInvalido =
            error.statusCode === 401;

        /**
         * Solo se borran las cookies si el token no vale.
         * Un fallo de base de datos no debe cerrar la sesion
         * del usuario: puede reintentar.
         */
        if (esInvalido) {

            clearAuthCookies(res);
            clearCsrfCookie(res);

        }

        res.status(
            esInvalido ? 401 : 500
        ).json({
            success: false,
            message:
                esInvalido
                    ? INVALID_REFRESH_MESSAGE
                    : INTERNAL_ERROR_MESSAGE
        });

    }
}

async function logout(req, res) {
    try {

        const raw =
            req.cookies?.[
                REFRESH_COOKIE_NAME
            ];

        if (raw) {

            await revokeRefreshToken(
                raw
            );

        }

    } catch (error) {

        clearAuthCookies(res);
        clearCsrfCookie(res);

        return res.status(500).json({
            success: false,
            message:
                INTERNAL_ERROR_MESSAGE
        });

    }

    clearAuthCookies(res);
    clearCsrfCookie(res);

    res.status(200).json({
        success: true
    });

}

/**
 * Permite recuperar el token CSRF tras recargar la pagina:
 * el de memoria se pierde, pero la cookie de sesion sigue
 * viva. Es un GET, asi que no pasa por la proteccion CSRF.
 */
function csrf(req, res) {

    const csrfToken =
        generateCsrfToken();

    setCsrfCookie(res, csrfToken);

    res.status(200).json({
        success: true,
        csrfToken
    });

}

function profile(req, res) {

    res.json({
        success: true,
        user: req.user
    });

}

module.exports = {
    register,
    login,
    refresh,
    logout,
    csrf,
    profile
};
