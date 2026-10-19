require("dotenv").config();

/**
 * El pepper se valida aqui, no en la utilidad, para que un
 * backend sin secreto refuse arrancar. server.js ya envuelve
 * la carga en try/catch y hace process.exit(1).
 */
const ADMIN_SESSION_PEPPER =
    process.env.ADMIN_SESSION_TOKEN_PEPPER;

/**
 * Peppers distintos para cada credencial: filtrar uno no
 * debe permitir falsificar la otra.
 */
const REFRESH_TOKEN_PEPPER =
    process.env.REFRESH_TOKEN_PEPPER;

/**
 * SameSite=None exige Secure: si no, el navegador descarta la
 * cookie. Se fuerza en ese caso para que un `none` mal
 * configurado no deje el login roto sin avisar.
 */
const RAW_SAME_SITE =
    String(
        process.env.COOKIE_SAMESITE ||
        "lax"
    ).toLowerCase();

const COOKIE_SAMESITE =
    [
        "lax",
        "strict",
        "none"
    ].includes(RAW_SAME_SITE)
        ? RAW_SAME_SITE
        : "lax";

const COOKIE_SECURE =
    COOKIE_SAMESITE === "none"
        ? true
        : (
            process.env.COOKIE_SECURE ===
                undefined
                ? process.env.NODE_ENV ===
                    "production"
                : process.env
                    .COOKIE_SECURE ===
                    "true"
        );

if (
    typeof ADMIN_SESSION_PEPPER !==
        "string" ||
    ADMIN_SESSION_PEPPER.length < 64 ||
    !/^[a-fA-F0-9]{64,}$/.test(
        ADMIN_SESSION_PEPPER
    ) ||
    ADMIN_SESSION_PEPPER ===
        process.env.JWT_SECRET
) {

    console.error(
        "❌ Configuración de sesión administrativa inválida"
    );

    process.exit(1);

}

if (
    typeof REFRESH_TOKEN_PEPPER !==
        "string" ||
    REFRESH_TOKEN_PEPPER.length < 64 ||
    !/^[a-fA-F0-9]{64,}$/.test(
        REFRESH_TOKEN_PEPPER
    ) ||
    REFRESH_TOKEN_PEPPER ===
        process.env.JWT_SECRET ||
    REFRESH_TOKEN_PEPPER ===
        ADMIN_SESSION_PEPPER
) {

    console.error(
        "❌ Configuración de refresh tokens inválida"
    );

    process.exit(1);

}

/**
 * Numero entero positivo desde el entorno, o el valor por
 * defecto. Una variable vacia o mal puesta no debe reducir el
 * pool a cero ni desactivar los timeouts.
 */
function positiveIntFromEnv(
    value,
    fallback
) {

    const parsed = Number(value);

    return (
        Number.isInteger(parsed) &&
        parsed > 0
    )
        ? parsed
        : fallback;

}

module.exports = {
    PORT: process.env.PORT || 3000,

    DB_HOST: process.env.DB_HOST,
    DB_PORT: process.env.DB_PORT,
    DB_NAME: process.env.DB_NAME,
    DB_USER: process.env.DB_USER,
    JWT_SECRET: process.env.JWT_SECRET,
    DB_PASSWORD: process.env.DB_PASSWORD,

    DB_POOL_MAX: positiveIntFromEnv(
        process.env.DB_POOL_MAX,
        10
    ),

    DB_POOL_IDLE_TIMEOUT_MS:
        positiveIntFromEnv(
            process.env.DB_POOL_IDLE_TIMEOUT_MS,
            10000
        ),

    DB_POOL_CONNECTION_TIMEOUT_MS:
        positiveIntFromEnv(
            process.env.DB_POOL_CONNECTION_TIMEOUT_MS,
            5000
        ),

    ADMIN_SESSION_TOKEN_PEPPER:
        ADMIN_SESSION_PEPPER,

    REFRESH_TOKEN_PEPPER:
        REFRESH_TOKEN_PEPPER,

    COOKIE_SAMESITE,
    COOKIE_SECURE,

    SSH_HOST: process.env.SSH_HOST,
    SSH_PORT: process.env.SSH_PORT,
    SSH_USER: process.env.SSH_USER,
    SSH_PASSWORD: process.env.SSH_PASSWORD
};