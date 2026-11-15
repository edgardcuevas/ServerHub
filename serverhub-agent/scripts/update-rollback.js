/**
 * Watchdog de la actualizacion del agente.
 *
 * Se ejecuta en una unidad de systemd aparte porque el reinicio
 * del agente mata todo su cgroup. Espera el plazo, comprueba que
 * el agente nuevo reporto su version y, si no lo hizo, restaura
 * el respaldo.
 */

const fs = require("fs");
const path = require("path");
const {
    execFile
} = require("child_process");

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

        const clave =
            actual.slice(2);

        if (clave === "self") {

            if (
                i + 1 < argv.length &&
                !String(argv[i + 1]).startsWith("--")
            ) {

                valores.self = argv[i + 1];
                i += 1;

            } else {

                valores.self = true;

            }

            continue;

        }

        valores[clave] = argv[i + 1];
        i += 1;

    }

    return valores;

}

function esSano(
    marcador,
    targetVersion,
    updateStartedAt
) {

    try {

        const datos =
            JSON.parse(
                fs.readFileSync(
                    marcador,
                    "utf8"
                )
            );

        return (
            datos.version === targetVersion &&
            Number(datos.startedAt) >=
                Number(updateStartedAt)
        );

    } catch {

        return false;

    }

}

function restaurar(
    installDir,
    backupDir
) {

    if (!fs.existsSync(backupDir)) {
        return false;
    }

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

    return true;

}

function reiniciarServicio(
    serviceName
) {

    return new Promise(
        (resolve, reject) => {

            execFile(
                "systemctl",
                [
                    "--no-block",
                    "restart",
                    serviceName
                ],
                error =>
                    error
                        ? reject(error)
                        : resolve()
            );

        }
    );

}

function escribirResultado(
    ruta,
    datos
) {

    if (!ruta) {
        return;
    }

    fs.mkdirSync(
        path.dirname(ruta),
        { recursive: true }
    );

    fs.writeFileSync(
        ruta,
        JSON.stringify(datos, null, 4) + "\n"
    );

}

async function main() {

    const args =
        leerArgumentos(
            process.argv.slice(2)
        );

    const retraso =
        Number(args["delay-ms"] || 60000);

    if (retraso > 0) {

        await new Promise(
            resolve =>
                setTimeout(
                    resolve,
                    retraso
                )
        );

    }

    const resultado = {
        attemptId:
            args["attempt-id"] || null,
        status: "FAILED",
        targetVersion:
            args["target-version"] || null,
        restoredVersion: null,
        at: new Date().toISOString()
    };

    try {

        if (
            esSano(
                args["started-marker"],
                args["target-version"],
                args["update-started-at"]
            )
        ) {

            resultado.status =
                "SUCCESS";

        } else if (
            restaurar(
                args["install-dir"],
                args["backup-dir"]
            )
        ) {

            resultado.status =
                "ROLLED_BACK";

            try {

                const paquete =
                    JSON.parse(
                        fs.readFileSync(
                            path.join(
                                args["install-dir"],
                                "package.json"
                            ),
                            "utf8"
                        )
                    );

                resultado.restoredVersion =
                    paquete.version || null;

            } catch {

                resultado.restoredVersion =
                    null;

            }

            await reiniciarServicio(
                args["service-name"] ||
                "serverhub-agent"
            );

        } else {

            resultado.status =
                "FAILED";

            resultado.error =
                "No hay respaldo para restaurar";

        }

    } catch (error) {

        resultado.status =
            "FAILED";

        resultado.error =
            error.message;

    }

    escribirResultado(
        args["result-file"],
        resultado
    );

    if (args.self) {

        try {

            fs.rmSync(
                args.self,
                { force: true }
            );

        } catch {

            // El fichero temporal no es critico.

        }

    }

    process.exit(
        resultado.status === "FAILED"
            ? 1
            : 0
    );

}

if (require.main === module) {

    main().catch(error => {

        console.error(error.message);
        process.exit(1);

    });

}

module.exports = {
    leerArgumentos,
    esSano,
    restaurar,
    reiniciarServicio,
    main
};
