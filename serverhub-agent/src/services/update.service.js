const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
    execFile,
    execFileSync,
    spawn
} = require("child_process");

const axios = require("axios");

const config =
    require("../config/config.json");

const logger =
    require("../utils/logger");

const VERSION_PATTERN =
    /^\d+\.\d+\.\d+$/;

const MAX_PACKAGE_BYTES =
    25 * 1024 * 1024;

const INSTALL_DIR =
    process.env.SERVERHUB_INSTALL_DIR ||
    path.resolve(__dirname, "..", "..");

const SERVICE_NAME =
    process.env.SERVERHUB_SERVICE_NAME ||
    "serverhub-agent";

const PUBLIC_KEY_PATH =
    process.env.SERVERHUB_UPDATE_PUBLIC_KEY ||
    path.join(
        __dirname,
        "..",
        "config",
        "update-public.pem"
    );

const STARTED_MARKER =
    path.join(
        INSTALL_DIR,
        "src",
        "runtime",
        "agent-started.json"
    );

function compararVersiones(
    a,
    b
) {

    const partesA =
        String(a).split(".").map(Number);

    const partesB =
        String(b).split(".").map(Number);

    const largo =
        Math.max(
            partesA.length,
            partesB.length
        );

    for (let i = 0; i < largo; i += 1) {

        const valorA = partesA[i] || 0;
        const valorB = partesB[i] || 0;

        if (valorA !== valorB) {
            return valorA > valorB ? 1 : -1;
        }

    }

    return 0;

}

function ejecutar(
    comando,
    args,
    opciones = {}
) {

    return new Promise(
        (resolve, reject) => {

            execFile(
                comando,
                args,
                {
                    timeout: 5 * 60 * 1000,
                    maxBuffer: 10 * 1024 * 1024,
                    ...opciones
                },
                (error, stdout, stderr) => {

                    if (error) {

                        error.stderr = stderr;
                        reject(error);
                        return;

                    }

                    resolve({
                        stdout,
                        stderr
                    });

                }
            );

        }
    );

}

function leerClavePublica() {

    return fs.readFileSync(
        PUBLIC_KEY_PATH,
        "utf8"
    );

}

function verificarSha256(
    bytes,
    esperado
) {

    const real =
        crypto
            .createHash("sha256")
            .update(bytes)
            .digest("hex");

    if (
        typeof esperado !== "string" ||
        !/^[a-f0-9]{64}$/.test(esperado)
    ) {

        return false;

    }

    return crypto.timingSafeEqual(
        Buffer.from(real, "hex"),
        Buffer.from(esperado, "hex")
    );

}

function verificarFirma(
    bytes,
    firma,
    clavePublica = leerClavePublica()
) {

    try {

        return crypto.verify(
            null,
            bytes,
            clavePublica,
            Buffer.from(firma, "base64")
        );

    } catch {

        return false;

    }

}

/**
 * Un tar puede traer rutas absolutas o ".." y escribir fuera
 * del directorio de extraccion. Se revisa antes de extraer.
 */
function validarEntradasTar(
    entradas
) {

    for (const entrada of entradas) {

        const limpia =
            entrada.replace(/^\.\//, "");

        /**
         * La entrada "./" representa el directorio raiz de
         * extraccion y no es un riesgo.
         */
        if (limpia === "") {
            continue;
        }

        if (
            limpia.startsWith("/") ||
            /^[A-Za-z]:[\\/]/.test(limpia) ||
            limpia.split(/[\\/]/).includes("..")
        ) {

            return false;

        }

    }

    return true;

}

async function contenidoTar(
    archivo
) {

    const { stdout } =
        await ejecutar(
            "tar",
            ["-tzf", archivo]
        );

    return stdout
        .split("\n")
        .map(linea => linea.trim())
        .filter(Boolean);

}

async function extraerTar(
    archivo,
    destino
) {

    await ejecutar(
        "tar",
        [
            "-xzf",
            archivo,
            "-C",
            destino
        ]
    );

}

function leerVersionPaquete(
    directorio
) {

    const paquete =
        JSON.parse(
            fs.readFileSync(
                path.join(
                    directorio,
                    "package.json"
                ),
                "utf8"
            )
        );

    const configuracion =
        JSON.parse(
            fs.readFileSync(
                path.join(
                    directorio,
                    "src",
                    "config",
                    "config.json"
                ),
                "utf8"
            )
        );

    if (
        paquete.name !== "serverhub-agent" ||
        !VERSION_PATTERN.test(
            paquete.version || ""
        ) ||
        paquete.version !==
            configuracion.version
    ) {

        throw new Error(
            "El paquete no tiene una versión válida"
        );

    }

    if (
        !fs.existsSync(
            path.join(
                directorio,
                "src",
                "index.js"
            )
        )
    ) {

        throw new Error(
            "El paquete no contiene src/index.js"
        );

    }

    return paquete.version;

}

/**
 * El paquete trae el config.json de fabrica. Si se copiara tal
 * cual, la actualizacion borraria la URL del backend que fijo
 * install.sh y dejaria el agente sin poder hablar.
 */
function mezclarConfiguracion(
    stagingDir,
    version
) {

    const rutaStaging =
        path.join(
            stagingDir,
            "src",
            "config",
            "config.json"
        );

    const rutaActual =
        path.join(
            INSTALL_DIR,
            "src",
            "config",
            "config.json"
        );

    const nueva =
        JSON.parse(
            fs.readFileSync(
                rutaStaging,
                "utf8"
            )
        );

    let actual = {};

    try {

        actual =
            JSON.parse(
                fs.readFileSync(
                    rutaActual,
                    "utf8"
                )
            );

    } catch {

        actual = {};

    }

    for (
        const clave of
        [
            "apiUrl",
            "agentToken",
            "agentSecret",
            "heartbeatIntervalMs",
            "statsIntervalMs"
        ]
    ) {

        if (actual[clave] !== undefined) {
            nueva[clave] = actual[clave];
        }

    }

    nueva.version = version;

    fs.writeFileSync(
        rutaStaging,
        JSON.stringify(nueva, null, 4) + "\n"
    );

}

function copiarRespaldo(
    installDir,
    backupDir
) {

    fs.rmSync(
        backupDir,
        {
            recursive: true,
            force: true
        }
    );

    fs.cpSync(
        installDir,
        backupDir,
        {
            recursive: true,
            force: true,
            filter: origen =>
                !origen.includes(
                    path.join("src", "runtime")
                ) &&
                !origen.includes(
                    path.join("src", "logs")
                ) &&
                !origen.includes(".git")
        }
    );

}

function restaurarRespaldo(
    installDir,
    backupDir
) {

    fs.rmSync(
        installDir,
        {
            recursive: true,
            force: true
        }
    );

    fs.renameSync(
        backupDir,
        installDir
    );

}

async function instalarDependencias(
    installDir
) {

    if (
        process.env.SERVERHUB_SKIP_NPM_INSTALL ===
        "1"
    ) {

        return;

    }

    const npm =
        process.env.SERVERHUB_NPM_BIN ||
        (process.platform === "win32"
            ? "npm.cmd"
            : "npm");

    await ejecutar(
        npm,
        [
            "ci",
            "--omit=dev",
            "--no-audit",
            "--no-fund"
        ],
        { cwd: installDir }
    );

}

async function programarWatchdog({
    attemptId,
    backupDir,
    targetVersion,
    updateStartedAt
}) {

    const scriptOrigen =
        path.join(
            __dirname,
            "..",
            "..",
            "scripts",
            "update-rollback.js"
        );

    const scriptTemporal =
        path.join(
            os.tmpdir(),
            `serverhub-rollback-${attemptId}-${Date.now()}.js`
        );

    fs.copyFileSync(
        scriptOrigen,
        scriptTemporal
    );

    const resultFile =
        path.join(
            INSTALL_DIR,
            "src",
            "runtime",
            `update-result-${attemptId}.json`
        );

    const argumentosWatchdog = [
        scriptTemporal,
        "--attempt-id",
        String(attemptId),
        "--install-dir",
        INSTALL_DIR,
        "--backup-dir",
        backupDir,
        "--target-version",
        targetVersion,
        "--update-started-at",
        String(updateStartedAt),
        "--started-marker",
        STARTED_MARKER,
        "--service-name",
        SERVICE_NAME,
        "--result-file",
        resultFile,
        "--self",
        scriptTemporal,
        "--delay-ms",
        String(
            Number(
                process.env.SERVERHUB_UPDATE_TIMEOUT_MS ||
                60000
            )
        )
    ];

    if (process.platform === "win32") {

        /**
         * En Windows no hay cgroup: un proceso detached sobrevive
         * al cierre del agente y puede restaurar el respaldo.
         */
        const hijo = spawn(
            process.execPath,
            argumentosWatchdog,
            {
                detached: true,
                stdio: "ignore"
            }
        );

        hijo.unref();

        return;

    }

    const unidad =
        `serverhub-agent-rollback-${attemptId}-${Date.now()}`;

    /**
     * systemd-run crea una unidad aparte. Un proceso hijo normal
     * moriria con el reinicio del agente (mismo cgroup) y no
     * podria restaurar el respaldo.
     */
    await ejecutar(
        "systemd-run",
        [
            `--unit=${unidad}`,
            "--collect",
            "--no-block",
            process.execPath,
            ...argumentosWatchdog
        ]
    );

}

function comprobarSistema() {

    if (process.platform === "win32") {

        try {

            execFileSync(
                "tar",
                ["--version"],
                { stdio: "ignore" }
            );

        } catch {

            throw new Error(
                "La actualización remota en Windows requiere tar"
            );

        }

        return;

    }

    if (process.platform !== "linux") {

        throw new Error(
            "La actualización remota requiere Linux con systemd"
        );

    }

    if (
        !fs.existsSync(
            "/run/systemd/system"
        )
    ) {

        throw new Error(
            "La actualización remota requiere systemd"
        );

    }

}

async function descargarPaquete(
    ruta
) {

    if (
        typeof ruta !== "string" ||
        !ruta.startsWith(
            "/api/agent/releases/"
        )
    ) {

        throw new Error(
            "Ruta de paquete no válida"
        );

    }

    const base =
        String(config.apiUrl)
            .replace(/\/+$/, "");

    const respuesta =
        await axios.get(
            `${base}${ruta}`,
            {
                responseType:
                    "arraybuffer",
                timeout: 60000,
                maxContentLength:
                    MAX_PACKAGE_BYTES,
                maxBodyLength:
                    MAX_PACKAGE_BYTES
            }
        );

    return Buffer.from(
        respuesta.data
    );

}

async function actualizarAgente(
    payload = {}
) {

    comprobarSistema();

    const {
        attemptId,
        version,
        path: rutaPaquete,
        sha256,
        signature,
        rollback
    } = payload;

    if (
        !Number.isSafeInteger(attemptId) ||
        !VERSION_PATTERN.test(version || "") ||
        typeof signature !== "string"
    ) {

        throw new Error(
            "Payload de actualización inválido"
        );

    }

    const comparacion =
        compararVersiones(
            version,
            config.version
        );

    if (
        !rollback &&
        comparacion <= 0
    ) {

        throw new Error(
            "La versión nueva debe ser mayor que la actual"
        );

    }

    if (
        rollback &&
        comparacion >= 0
    ) {

        throw new Error(
            "La reversión exige una versión anterior"
        );

    }

    const bytes =
        await descargarPaquete(
            rutaPaquete
        );

    if (bytes.length > MAX_PACKAGE_BYTES) {

        throw new Error(
            "El paquete supera el tamaño máximo"
        );

    }

    if (
        !verificarSha256(
            bytes,
            sha256
        )
    ) {

        throw new Error(
            "SHA-256 del paquete no coincide"
        );

    }

    if (
        !verificarFirma(
            bytes,
            signature
        )
    ) {

        throw new Error(
            "Firma del paquete no válida"
        );

    }

    const temporal =
        path.join(
            os.tmpdir(),
            `serverhub-agent-${attemptId}.tar.gz`
        );

    const staging =
        path.join(
            os.tmpdir(),
            `serverhub-agent-${attemptId}-stage`
        );

    const backupDir =
        `${INSTALL_DIR}.update-backup`;

    let backupCreado = false;

    try {

        fs.writeFileSync(
            temporal,
            bytes,
            { mode: 0o600 }
        );

        const entradas =
            await contenidoTar(
                temporal
            );

        if (!validarEntradasTar(entradas)) {

            throw new Error(
                "El paquete contiene rutas no permitidas"
            );

        }

        fs.rmSync(
            staging,
            {
                recursive: true,
                force: true
            }
        );

        fs.mkdirSync(
            staging,
            { recursive: true }
        );

        await extraerTar(
            temporal,
            staging
        );

        const versionPaquete =
            leerVersionPaquete(
                staging
            );

        if (versionPaquete !== version) {

            throw new Error(
                "La versión del paquete no coincide"
            );

        }

        mezclarConfiguracion(
            staging,
            version
        );

        const updateStartedAt =
            Date.now();

        if (process.platform === "win32") {

            const aplicador =
                path.join(
                    __dirname,
                    "..",
                    "..",
                    "scripts",
                    "update-apply.js"
                );

            const aplicadorTemporal =
                path.join(
                    os.tmpdir(),
                    `serverhub-apply-${attemptId}.js`
                );

            fs.copyFileSync(
                aplicador,
                aplicadorTemporal
            );

            const hijo = spawn(
                process.execPath,
                [
                    aplicadorTemporal,
                    "--pid",
                    String(process.pid),
                    "--install-dir",
                    INSTALL_DIR,
                    "--staging-dir",
                    staging,
                    "--backup-dir",
                    backupDir,
                    "--target-version",
                    version,
                    "--marker",
                    STARTED_MARKER,
                    "--self",
                    aplicadorTemporal
                ],
                {
                    detached: true,
                    stdio: "ignore"
                }
            );

            hijo.unref();

            await programarWatchdog({
                attemptId,
                backupDir,
                targetVersion: version,
                updateStartedAt
            });

            logger.info(
                `📦 Paquete ${version} listo; reinicia el agente para aplicarlo`
            );

            return {
                phase: "INSTALLED",
                version,
                restartRequired: true
            };

        }

        copiarRespaldo(
            INSTALL_DIR,
            backupDir
        );

        backupCreado = true;

        try {

            fs.cpSync(
                staging,
                INSTALL_DIR,
                {
                    recursive: true,
                    force: true
                }
            );

            await instalarDependencias(
                INSTALL_DIR
            );

        } catch (error) {

            restaurarRespaldo(
                INSTALL_DIR,
                backupDir
            );

            backupCreado = false;

            throw error;

        }

        await programarWatchdog({
            attemptId,
            backupDir,
            targetVersion: version,
            updateStartedAt
        });

        logger.info(
            `📦 Paquete ${version} instalado; reinicio pendiente`
        );

        return {
            phase: "INSTALLED",
            version,
            restartRequired: true
        };

    } catch (error) {

        if (
            backupCreado &&
            fs.existsSync(backupDir)
        ) {

            try {

                restaurarRespaldo(
                    INSTALL_DIR,
                    backupDir
                );

            } catch (restaurarError) {

                logger.error(
                    `❌ No se pudo restaurar el respaldo: ${restaurarError.message}`
                );

            }

        }

        throw error;

    } finally {

        fs.rmSync(
            temporal,
            {
                recursive: true,
                force: true
            }
        );

        if (process.platform !== "win32") {

            fs.rmSync(
                staging,
                {
                    recursive: true,
                    force: true
                }
            );

        }

    }

}

async function reiniciarServicio() {

    if (process.platform === "win32") {

        /**
         * En Windows no hay servicio systemd. Se cierra el proceso
         * tras reportar para que el usuario lo vuelva a arrancar;
         * el watchdog restaura el respaldo si no aparece la version
         * nueva en 60 segundos.
         */
        setTimeout(
            () => process.exit(0),
            3000
        );

        return;

    }

    await ejecutar(
        "systemctl",
        [
            "--no-block",
            "restart",
            SERVICE_NAME
        ]
    );

}

/**
 * El watchdog solo conserva la version nueva si el agente
 * consiguio hablar con el backend. Un proceso vivo que no
 * reporta no demuestra que la actualizacion sea buena.
 */
function marcarArranqueCorrecto() {

    fs.mkdirSync(
        path.dirname(STARTED_MARKER),
        { recursive: true }
    );

    fs.writeFileSync(
        STARTED_MARKER,
        JSON.stringify(
            {
                version:
                    config.version,
                startedAt:
                    Date.now()
            },
            null,
            4
        ) + "\n",
        { mode: 0o600 }
    );

}

module.exports = {
    compararVersiones,
    validarEntradasTar,
    verificarSha256,
    verificarFirma,
    leerVersionPaquete,
    mezclarConfiguracion,
    actualizarAgente,
    reiniciarServicio,
    marcarArranqueCorrecto,
    MAX_PACKAGE_BYTES
};
