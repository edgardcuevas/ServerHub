/**
 * Construye y firma un paquete de actualizacion del agente.
 *
 * Uso: node scripts/publish-update.js --version 1.0.1
 *
 * La clave privada vive fuera del repositorio. El backend lee
 * el manifiesto y el agente comprueba SHA-256 y firma antes de
 * instalar nada.
 */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
    execFile
} = require("child_process");

const RAIZ_AGENTE =
    path.resolve(__dirname, "..");

const RAIZ_BACKEND =
    path.resolve(
        RAIZ_AGENTE,
        "..",
        "backend"
    );

const VERSION_PATTERN =
    /^\d+\.\d+\.\d+$/;

function leerArgumentos(
    argv
) {

    const valores = {};

    for (
        let i = 0;
        i < argv.length;
        i += 1
    ) {

        const actual = argv[i];

        if (!actual.startsWith("--")) {
            continue;
        }

        valores[actual.slice(2)] =
            argv[i + 1];

        i += 1;

    }

    return valores;

}

function compararVersiones(
    a,
    b
) {

    const partesA =
        String(a).split(".").map(Number);

    const partesB =
        String(b).split(".").map(Number);

    for (
        let i = 0;
        i < Math.max(
            partesA.length,
            partesB.length
        );
        i += 1
    ) {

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
    args
) {

    return new Promise(
        (resolve, reject) => {

            execFile(
                comando,
                args,
                {
                    maxBuffer:
                        10 * 1024 * 1024
                },
                (error, stdout, stderr) => {

                    if (error) {

                        error.stderr = stderr;
                        reject(error);
                        return;

                    }

                    resolve(stdout);

                }
            );

        }
    );

}

function excluir(origen) {

    const relativo =
        path.relative(
            RAIZ_AGENTE,
            origen
        );

    if (relativo === "") {
        return true;
    }

    const partes =
        relativo.split(path.sep);

    if (
        partes.includes("node_modules") ||
        partes.includes(".git") ||
        partes.includes("tests")
    ) {

        return false;

    }

    if (
        relativo ===
            path.join("src", "logs") ||
        relativo ===
            path.join("src", "runtime")
    ) {

        return false;

    }

    return true;

}

async function construirPaquete(
    version
) {

    if (!VERSION_PATTERN.test(version)) {

        throw new Error(
            "Versión inválida: usa x.y.z"
        );

    }

    const staging =
        fs.mkdtempSync(
            path.join(
                os.tmpdir(),
                "serverhub-agent-publish-"
            )
        );

    try {

        fs.cpSync(
            RAIZ_AGENTE,
            staging,
            {
                recursive: true,
                filter: excluir
            }
        );

        for (
            const relativo of
            [
                "package.json",
                path.join(
                    "src",
                    "config",
                    "config.json"
                )
            ]
        ) {

            const ruta =
                path.join(
                    staging,
                    relativo
                );

            const datos =
                JSON.parse(
                    fs.readFileSync(
                        ruta,
                        "utf8"
                    )
                );

            datos.version = version;

            fs.writeFileSync(
                ruta,
                JSON.stringify(
                    datos,
                    null,
                    4
                ) + "\n"
            );

        }

        const salida =
            path.join(
                os.tmpdir(),
                `serverhub-agent-${version}-${Date.now()}.tar.gz`
            );

        await ejecutar(
            "tar",
            [
                "-czf",
                salida,
                "-C",
                staging,
                "."
            ]
        );

        return salida;

    } finally {

        fs.rmSync(
            staging,
            {
                recursive: true,
                force: true
            }
        );

    }

}

function leerClavePrivada(
    ruta
) {

    return crypto.createPrivateKey(
        fs.readFileSync(
            ruta,
            "utf8"
        )
    );

}

function firmar(
    bytes,
    clavePrivada
) {

    return crypto
        .sign(
            null,
            bytes,
            clavePrivada
        )
        .toString("base64");

}

function actualizarManifiesto(
    ruta,
    release
) {

    let manifiesto =
        { versions: {} };

    try {

        manifiesto =
            JSON.parse(
                fs.readFileSync(
                    ruta,
                    "utf8"
                )
            );

    } catch {

        manifiesto = { versions: {} };

    }

    if (
        !manifiesto.versions ||
        typeof manifiesto.versions !== "object"
    ) {

        manifiesto.versions = {};

    }

    manifiesto.versions[release.version] =
        release;

    manifiesto.latest =
        Object.keys(manifiesto.versions)
            .sort(
                (a, b) =>
                    compararVersiones(
                        b,
                        a
                    )
            )[0];

    fs.writeFileSync(
        ruta,
        JSON.stringify(
            manifiesto,
            null,
            4
        ) + "\n"
    );

}

async function main() {

    const args =
        leerArgumentos(
            process.argv.slice(2)
        );

    const paquete =
        JSON.parse(
            fs.readFileSync(
                path.join(
                    RAIZ_AGENTE,
                    "package.json"
                ),
                "utf8"
            )
        );

    const version =
        args.version ||
        paquete.version;

    const clavePath =
        args.key ||
        process.env
            .SERVERHUB_UPDATE_SIGNING_KEY ||
        path.join(
            os.homedir(),
            ".serverhub",
            "update-signing-key.pem"
        );

    const outDir =
        path.resolve(
            args.out ||
            path.join(
                RAIZ_BACKEND,
                "releases"
            )
        );

    const clavePrivada =
        leerClavePrivada(
            clavePath
        );

    const temporal =
        await construirPaquete(
            version
        );

    try {

        const bytes =
            fs.readFileSync(
                temporal
            );

        const sha256 =
            crypto
                .createHash("sha256")
                .update(bytes)
                .digest("hex");

        const signature =
            firmar(
                bytes,
                clavePrivada
            );

        fs.mkdirSync(
            outDir,
            { recursive: true }
        );

        const nombre =
            `serverhub-agent-${version}.tar.gz`;

        const destino =
            path.join(
                outDir,
                nombre
            );

        fs.copyFileSync(
            temporal,
            destino
        );

        actualizarManifiesto(
            path.join(
                outDir,
                "manifest.json"
            ),
            {
                version,
                file: nombre,
                sha256,
                signature,
                publishedAt:
                    new Date().toISOString()
            }
        );

        /**
         * El backend sirve este script como /api/agent/install.sh.
         * Se copia junto a los paquetes para que el backend no
         * dependa del arbol de codigo del agente.
         */
        fs.copyFileSync(
            path.join(
                RAIZ_AGENTE,
                "scripts",
                "bootstrap.sh"
            ),
            path.join(
                outDir,
                "install.sh"
            )
        );

        console.log(
            `Publicado ${nombre}`
        );

        console.log(`SHA-256: ${sha256}`);

        console.log(
            `Destino: ${destino}`
        );

    } finally {

        fs.rmSync(
            temporal,
            {
                force: true
            }
        );

    }

}

if (require.main === module) {

    main().catch(error => {

        console.error(error.message);
        process.exit(1);

    });

}

module.exports = {
    leerArgumentos,
    compararVersiones,
    construirPaquete,
    leerClavePrivada,
    firmar,
    actualizarManifiesto
};
