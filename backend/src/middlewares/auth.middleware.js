const jwt = require("jsonwebtoken");

const { JWT_SECRET } = require("../config/env");

const {
    ACCESS_COOKIE_NAME
} = require("../utils/cookie.util");

/**
 * La cookie manda sobre la cabecera: si el navegador ya tiene
 * sesion, una cabecera vieja no debe resucitarla. El fallback
 * mantiene funcionando a los clientes que usan Bearer.
 */
function tokenDeLaPeticion(req) {

    const cookie =
        req.cookies?.[
            ACCESS_COOKIE_NAME
        ];

    if (
        typeof cookie === "string" &&
        cookie !== ""
    ) {

        return cookie;

    }

    const cabecera =
        req.headers.authorization;

    if (
        typeof cabecera !== "string"
    ) {

        return null;

    }

    const partes =
        cabecera.split(" ");

    if (
        partes.length !== 2 ||
        partes[0] !== "Bearer" ||
        partes[1] === ""
    ) {

        return null;

    }

    return partes[1];

}

function authenticate(req, res, next) {

    try {

        const token =
            tokenDeLaPeticion(req);

        if (!token) {

            return res.status(401).json({
                success: false,
                message: "Token requerido"
            });

        }

        const decoded = jwt.verify(
            token,
            JWT_SECRET
        );

        req.user = decoded;

        next();

    } catch (error) {

        return res.status(401).json({
            success: false,
            message: "Token inválido"
        });

    }

}

module.exports = {
    authenticate
};
