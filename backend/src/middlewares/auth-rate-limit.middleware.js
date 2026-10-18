/**
 * Rate limiting del login y del registro de usuarios.
 *
 * Son las dos rutas publicas que tocan bcrypt, que esta
 * disenado para tardar ~100 ms por operacion. Sin un limite,
 * cualquier peticion sin autenticar puede quemar CPU del
 * backend de forma indefinida.
 */
const {
    rateLimit,
    ipKeyGenerator
} = require("express-rate-limit");

/**
 * Ventana de 15 minutos, la misma que usan los otros dos
 * limitadores del proyecto.
 */
const DEFAULT_WINDOW_MS =
    15 * 60 * 1000;

/**
 * 10 intentos de login por IP cada 15 minutos: holgado para
 * uso legitimo (un equipo entero tras la misma NAT) y
 * demasiado poco para un ataque automatizado.
 */
const DEFAULT_LOGIN_LIMIT =
    10;

/**
 * 6 registros por IP. Mas estricto que el login porque
 * registrarse no admite reintentos legitimos.
 */
const DEFAULT_REGISTER_LIMIT =
    6;

const TOO_MANY_LOGIN_ATTEMPTS =
    "Demasiados intentos de inicio de sesión. Intenta nuevamente más tarde.";

const TOO_MANY_REGISTER_ATTEMPTS =
    "Demasiados intentos de registro. Intenta nuevamente más tarde.";

/**
 * El limite se cuenta solo por IP, no por correo: si la cuota fuera
 * por correo, un atacante bloquearia a una victima sin conocer su
 * contrasena, solo enviando su correo muchas veces.
 */
function createAuthRateLimit(
    options = {}
) {

    return rateLimit({
        windowMs:
            options.windowMs ??
            DEFAULT_WINDOW_MS,

        limit:
            options.limit ??
            DEFAULT_REGISTER_LIMIT,

        /**
         * Agrupa IPv6 por prefijo, para que tener muchas
         * direcciones no sirva para multiplicar la cuota.
         */
        keyGenerator: req =>
            ipKeyGenerator(
                req.ip
            ),

        standardHeaders: "draft-8",
        legacyHeaders: false,
        statusCode: 429,

        /**
         * Cuentan exitos y fallos: un login correcto tambien
         * revela si la contrasena es correcta.
         */
        skipSuccessfulRequests: false,
        skipFailedRequests: false,

        message: {
            success: false,
            message:
                options.message ??
                TOO_MANY_REGISTER_ATTEMPTS
        }
    });

}

module.exports = {
    createAuthRateLimit,
    DEFAULT_WINDOW_MS,
    DEFAULT_LOGIN_LIMIT,
    DEFAULT_REGISTER_LIMIT,
    TOO_MANY_LOGIN_ATTEMPTS,
    TOO_MANY_REGISTER_ATTEMPTS
};