require("dotenv").config();

const path = require("path");

const logger = require("../utils/logger");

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

const JWT_SECRET =
    process.env.JWT_SECRET;

if (
    typeof JWT_SECRET !== "string" ||
    JWT_SECRET.trim() === ""
) {

    logger.error(
        "❌ JWT_SECRET es obligatorio para iniciar el backend"
    );

    process.exit(1);

}

function trustProxyFromEnv(value) {

    if (
        value === undefined ||
        value.trim() === ""
    ) {

        return false;

    }

    const normalized =
        value.trim().toLowerCase();

    if (normalized === "true") {
        return true;
    }

    if (normalized === "false") {
        return false;
    }

    if (/^\d+$/.test(normalized)) {

        const hops =
            Number(normalized);

        if (Number.isSafeInteger(hops)) {
            return hops;
        }

    }

    logger.error(
        "❌ TRUST_PROXY inválido: usa true, false o un número entero de saltos"
    );

    process.exit(1);

}

const TRUST_PROXY =
    trustProxyFromEnv(
        process.env.TRUST_PROXY
    );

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

    logger.error(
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

    logger.error(
        "❌ Configuración de refresh tokens inválida"
    );

    process.exit(1);

}

/**
 * Modo de autenticacion del agente. `legacy` acepta la firma
 * antigua mientras se migran los agentes; `strict` solo la
 * nueva. Un valor desconocido para el arranque: caer en legacy
 * por un error de tecleo dejaria la firma debil activa sin
 * avisar.
 */
const RAW_AGENT_AUTH_MODE =
    String(
        process.env.AGENT_AUTH_MODE ||
        "legacy"
    ).toLowerCase();

if (
    ![
        "legacy",
        "strict"
    ].includes(RAW_AGENT_AUTH_MODE)
) {

    logger.error(
        "❌ AGENT_AUTH_MODE inválido: usa legacy o strict"
    );

    process.exit(1);

}

const AGENT_AUTH_MODE =
    RAW_AGENT_AUTH_MODE;

const AGENT_UPDATE_TIMEOUT_MS =
    positiveIntFromEnv(
        process.env.AGENT_UPDATE_TIMEOUT_MS,
        60 * 1000
    );

/**
 * Una preparacion puede tardar en actualizar paquetes. Pasado este
 * plazo sin respuesta, el job de limpieza marca el paso FAILED y
 * libera el reintento.
 */
const PREPARATION_STEP_TIMEOUT_MS =
    positiveIntFromEnv(
        process.env.PREPARATION_STEP_TIMEOUT_MS,
        30 * 60 * 1000
    );

/**
 * La receta usa adaptadores que no existen en versiones anteriores
 * del agente. El gate evita encolar un comando que acabaria en
 * "Comando no soportado".
 */
const AGENT_MIN_VERSION =
    process.env.AGENT_MIN_VERSION ||
    "1.1.0";

/**
 * El script de publicacion deja los paquetes y el manifiesto
 * aqui. Se puede mover con AGENT_RELEASES_DIR para servir los
 * paquetes desde otro volumen.
 */
const AGENT_RELEASES_DIR =
    process.env.AGENT_RELEASES_DIR
        ? path.resolve(
            process.env.AGENT_RELEASES_DIR
        )
        : path.resolve(
            __dirname,
            "..",
            "..",
            "releases"
        );

/**
 * Instalador de un solo comando. El script de publicacion lo
 * copia junto a los paquetes, asi que el backend no depende
 * del arbol de codigo del agente.
 */
const AGENT_INSTALLER_PATH =
    process.env.AGENT_INSTALLER_PATH
        ? path.resolve(
            process.env.AGENT_INSTALLER_PATH
        )
        : path.join(
            AGENT_RELEASES_DIR,
            "install.sh"
        );

/**
 * URL publica con la que los agentes hablaran con el backend.
 * Si esta vacia se usa el Host de la peticion: en pruebas sirve
 * una IP y en produccion un dominio, sin cambiar codigo.
 */
const PUBLIC_BASE_URL =
    (process.env.PUBLIC_BASE_URL || "")
        .trim()
        .replace(/\/+$/, "");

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
    JWT_SECRET,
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

    /**
     * Una transferencia abandonada no vuelve a tocar el registro;
     * el barrido periodicico la libera al superar este TTL.
     */
    STREAM_REGISTRY_TTL_MS:
        positiveIntFromEnv(
            process.env.STREAM_REGISTRY_TTL_MS,
            60 * 60 * 1000
        ),

    STREAM_REGISTRY_SWEEP_MS:
        positiveIntFromEnv(
            process.env.STREAM_REGISTRY_SWEEP_MS,
            60 * 1000
        ),

    ADMIN_SESSION_TOKEN_PEPPER:
        ADMIN_SESSION_PEPPER,

    REFRESH_TOKEN_PEPPER:
        REFRESH_TOKEN_PEPPER,

    COOKIE_SAMESITE,
    COOKIE_SECURE,

    TRUST_PROXY,

    AGENT_AUTH_MODE,

    AGENT_UPDATE_TIMEOUT_MS,

    AGENT_RELEASES_DIR,

    AGENT_INSTALLER_PATH,

    PUBLIC_BASE_URL,

    PREPARATION_STEP_TIMEOUT_MS,

    AGENT_MIN_VERSION,

    /**
     * SMTP para el canal de email. Si falta SMTP_HOST el canal
     * se puede crear, pero el envio falla con un mensaje claro
     * y la pantalla de ajustes lo marca como no disponible.
     */
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: positiveIntFromEnv(
        process.env.SMTP_PORT,
        587
    ),
    SMTP_SECURE:
        process.env.SMTP_SECURE === "true",
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    MAIL_FROM:
        process.env.MAIL_FROM ||
        "ServerHub <no-reply@serverhub.local>",

    /**
     * Telegram usa una URL fija; solo el token y el chat_id
     * vienen del usuario. La base es configurable para poder
     * apuntar a un servidor local en las pruebas.
     */
    TELEGRAM_API_BASE:
        process.env.TELEGRAM_API_BASE ||
        "https://api.telegram.org",

    NOTIFICATION_BATCH_SIZE:
        positiveIntFromEnv(
            process.env.NOTIFICATION_BATCH_SIZE,
            25
        ),

    NOTIFICATION_MAX_ATTEMPTS:
        positiveIntFromEnv(
            process.env.NOTIFICATION_MAX_ATTEMPTS,
            3
        ),

    WEBHOOK_TIMEOUT_MS:
        positiveIntFromEnv(
            process.env.WEBHOOK_TIMEOUT_MS,
            5000
        )
};
