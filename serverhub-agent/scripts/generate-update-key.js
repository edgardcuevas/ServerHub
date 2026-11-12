/**
 * Genera el par Ed25519 con el que se firman las
 * actualizaciones del agente.
 *
 * La privada nunca va al repositorio. La publica se instala
 * con el agente y es la unica que puede verificar paquetes.
 *
 * Uso: node scripts/generate-update-key.js [--force]
 */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const RUTA_PRIVADA =
    process.env.SERVERHUB_UPDATE_SIGNING_KEY ||
    path.join(
        os.homedir(),
        ".serverhub",
        "update-signing-key.pem"
    );

const RUTA_PUBLICA =
    path.join(
        __dirname,
        "..",
        "src",
        "config",
        "update-public.pem"
    );

function generarPar() {

    const par =
        crypto.generateKeyPairSync(
            "ed25519"
        );

    return {
        privada:
            par.privateKey.export({
                type: "pkcs8",
                format: "pem"
            }),
        publica:
            par.publicKey.export({
                type: "spki",
                format: "pem"
            })
    };

}

function escribirClave(
    ruta,
    contenido,
    modo
) {

    fs.mkdirSync(
        path.dirname(ruta),
        { recursive: true }
    );

    fs.writeFileSync(
        ruta,
        contenido,
        { mode: modo }
    );

    // writeFileSync solo aplica el modo al crear.
    if (process.platform !== "win32") {
        fs.chmodSync(ruta, modo);
    }

}

function main() {

    const force =
        process.argv.includes("--force");

    if (
        fs.existsSync(RUTA_PRIVADA) &&
        !force
    ) {

        console.error(
            `La clave privada ya existe en ${RUTA_PRIVADA}.\n` +
            "Usa --force solo si vas a reinstalar la clave publica en todos los agentes."
        );

        process.exit(1);

    }

    const { privada, publica } =
        generarPar();

    escribirClave(
        RUTA_PRIVADA,
        privada,
        0o600
    );

    escribirClave(
        RUTA_PUBLICA,
        publica,
        0o644
    );

    console.log(
        `Clave privada: ${RUTA_PRIVADA}`
    );

    console.log(
        `Clave publica: ${RUTA_PUBLICA}`
    );

    console.log(
        "Guarda la privada fuera de git. Cambiar la publica obliga a reinstalar los agentes."
    );

}

if (require.main === module) {
    main();
}

module.exports = {
    generarPar,
    escribirClave,
    RUTA_PRIVADA,
    RUTA_PUBLICA
};
