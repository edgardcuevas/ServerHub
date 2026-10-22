const fs = require("fs");
const path = require("path");
const os = require("os");

const LINUX_DIR = "/etc/serverhub";
const FILE_NAME = "credentials.json";
const WINDOWS_DIR = "ServerHub";

function expandirHome(valor, rutas) {

    if (valor === "~") {
        return os.homedir();
    }

    if (
        valor.startsWith("~/") ||
        valor.startsWith("~\\")
    ) {

        return rutas.join(
            os.homedir(),
            valor.slice(2)
        );

    }

    return valor;

}

function puedeEscribir(directorio) {

    try {

        fs.mkdirSync(
            directorio,
            {
                recursive: true,
                mode: 0o700
            }
        );

        fs.accessSync(
            directorio,
            fs.constants.W_OK
        );

        return true;

    } catch {

        return false;

    }

}

/**
 * $SERVERHUB_CREDENTIALS_PATH manda siempre. Sin el, en Linux se
 * usa /etc/serverhub si el usuario puede escribir ahi y, si no,
 * ~/.serverhub: un agente sin root debe poder arrancar.
 */
function resolverRutaCredenciales({
    platform = process.platform,
    envPath,
    home = os.homedir(),
    programData,
    canWrite = puedeEscribir
} = {}) {

    const rutas =
        platform === "win32"
            ? path.win32
            : path.posix;

    const override =
        envPath === undefined
            ? process.env
                .SERVERHUB_CREDENTIALS_PATH
            : envPath;

    if (override) {

        return rutas.resolve(
            expandirHome(
                String(override),
                rutas
            )
        );

    }

    if (platform === "win32") {

        const base =
            programData === undefined
                ? (
                    process.env.ProgramData ||
                    "C:\\ProgramData"
                )
                : programData;

        return rutas.join(
            base,
            WINDOWS_DIR,
            FILE_NAME
        );

    }

    if (canWrite(LINUX_DIR)) {

        return rutas.join(
            LINUX_DIR,
            FILE_NAME
        );

    }

    return rutas.join(
        home,
        ".serverhub",
        FILE_NAME
    );

}

function getCredentialsPath() {

    return resolverRutaCredenciales();

}

function ensureDirectory() {

    const credentialsPath =
        getCredentialsPath();

    const directory =
        path.dirname(credentialsPath);

    try {

        fs.mkdirSync(
            directory,
            {
                recursive: true,
                mode: 0o700
            }
        );

    } catch (error) {

        throw new Error(
            "No se pudo crear el directorio " +
            `de credenciales (${directory}): ` +
            error.message
        );

    }

}

function loadCredentials() {

    const credentialsPath =
        getCredentialsPath();

    if (!fs.existsSync(credentialsPath)) {

        return {
            agentToken: "",
            agentSecret: ""
        };

    }

    return JSON.parse(
        fs.readFileSync(
            credentialsPath,
            "utf8"
        )
    );

}

function saveCredentials(
    agentToken,
    agentSecret
) {

    ensureDirectory();

    const credentialsPath =
        getCredentialsPath();

    fs.writeFileSync(
        credentialsPath,
        JSON.stringify(
            {
                agentToken,
                agentSecret
            },
            null,
            4
        ),
        { mode: 0o600 }
    );

    /**
     * El modo de writeFileSync solo se aplica al crear. Si el
     * fichero ya existia con 0644, hay que corregirlo.
     */
    if (process.platform !== "win32") {

        fs.chmodSync(
            credentialsPath,
            0o600
        );

    }

}

function clearCredentials() {

    saveCredentials("", "");

}

function migrateFromConfig(config) {

    const credentials =
        loadCredentials();

    if (
        credentials.agentToken &&
        credentials.agentSecret
    ) {

        return;
    }

    if (
        !config.agentToken ||
        !config.agentSecret
    ) {

        return;
    }

    saveCredentials(
        config.agentToken,
        config.agentSecret
    );

}

module.exports = {
    loadCredentials,
    saveCredentials,
    clearCredentials,
    getCredentialsPath,
    resolverRutaCredenciales,
    migrateFromConfig
};
