const fs = require("fs");

const {
    AGENT_INSTALLER_PATH,
    PUBLIC_BASE_URL
} = require("../config/env");

const {
    listReleases
} = require("./agent-update.service");

/**
 * El Host lo controla el cliente. Si se colara un espacio, un
 * `;` o un `$` dentro del comando que copia el administrador,
 * al pegarlo se ejecutaria otra cosa. Por eso la URL publica
 * se valida antes de formar el comando.
 */
const HOST_PATTERN =
    /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:]+\])(?::\d{1,5})?$/;

const RUTA_PATTERN =
    /^(?:\/[A-Za-z0-9._~-]+)*$/;

const CLAVE_PATTERN =
    /^SHUB-[A-F0-9]{32}$/;

function normalizarBaseUrl(valor) {

    if (typeof valor !== "string") {
        return null;
    }

    const texto =
        valor.trim().replace(/\/+$/, "");

    const partes =
        texto.match(
            /^(https?):\/\/([^/]+)(\/.*)?$/
        );

    if (!partes) {
        return null;
    }

    const [, protocolo, host, ruta] = partes;

    if (!HOST_PATTERN.test(host)) {
        return null;
    }

    if (ruta && !RUTA_PATTERN.test(ruta)) {
        return null;
    }

    return `${protocolo}://${host}${ruta || ""}`;

}

/**
 * PUBLIC_BASE_URL manda cuando existe (produccion detras de un
 * proxy). Si no, se usa el Host con el que el administrador
 * entro al panel: sirve igual una IP de pruebas que un dominio.
 */
function baseUrlDePeticion(req) {

    const configurada =
        normalizarBaseUrl(PUBLIC_BASE_URL);

    if (configurada) {
        return configurada;
    }

    if (!req || typeof req.get !== "function") {
        return null;
    }

    const host = req.get("host");

    if (!host) {
        return null;
    }

    return normalizarBaseUrl(
        `${req.protocol}://${host}`
    );

}

function comandoInstalacion(
    baseUrl,
    registrationKey
) {

    const clave =
        String(registrationKey || "").trim();

    if (!baseUrl || !CLAVE_PATTERN.test(clave)) {
        return null;
    }

    return [

        `curl -fsSL ${baseUrl}/api/agent/install.sh \\`,
        "  | sudo bash -s -- \\",
        `      --api-url ${baseUrl} \\`,
        `      --registration-key ${clave}`

    ].join("\n");

}

/**
 * Datos que acompanan a la clave de registro. Si no hay URL
 * publica fiable, el comando va a null y la UI muestra las
 * instrucciones manuales en lugar de un comando roto.
 */
function datosInstalacion(
    req,
    registrationKey
) {

    const baseUrl =
        baseUrlDePeticion(req);

    return {
        baseUrl,
        command: comandoInstalacion(
            baseUrl,
            registrationKey
        )
    };

}

function leerInstalador() {

    try {

        return fs.readFileSync(
            AGENT_INSTALLER_PATH
        );

    } catch {

        return null;

    }

}

function ultimaVersion() {

    const releases = listReleases();

    return releases[0] || null;

}

module.exports = {
    normalizarBaseUrl,
    baseUrlDePeticion,
    comandoInstalacion,
    datosInstalacion,
    leerInstalador,
    ultimaVersion
};
