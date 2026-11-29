const fs = require("fs");
const path = require("path");

const RUTA_LOCK = path.join(
    __dirname,
    "..",
    "runtime",
    "serverhub-agent.lock"
);

function leerPid(ruta = RUTA_LOCK) {

    try {

        const contenido =
            fs.readFileSync(ruta, "utf8").trim();

        if (!/^\d+$/.test(contenido)) {
            return null;
        }

        const pid = Number(contenido);

        return Number.isSafeInteger(pid) && pid > 0
            ? pid
            : null;

    } catch {

        return null;

    }

}

function procesoVivo(pid) {

    if (!Number.isInteger(pid) || pid <= 0) {
        return false;
    }

    try {

        process.kill(pid, 0);

        return true;

    } catch (error) {

        return error.code === "EPERM";

    }

}

/**
 * Un lock es obsoleto si no se puede leer o si el PID ya no
 * existe. process.kill(pid, 0) comprueba lo mismo en Windows.
 */
/**
 * Un PID puede reutilizarse tras un reinicio: el lock quedaria
 * apuntando a un proceso cualquiera y el agente no arrancaria
 * nunca. En Linux se comprueba ademas que el proceso sea el
 * agente leyendo /proc.
 */
function esProcesoDelAgente(pid) {

    if (!fs.existsSync("/proc")) {
        return true;
    }

    let contenido;

    try {

        contenido = fs.readFileSync(
            `/proc/${pid}/cmdline`,
            "utf8"
        );

    } catch {

        return false;

    }

    const script =
        process.argv[1] || "";

    return (
        contenido.includes("serverhub-agent") ||
        (script !== "" && contenido.includes(script))
    );

}

function esLockObsoleto(ruta = RUTA_LOCK) {

    if (!fs.existsSync(ruta)) {
        return true;
    }

    const pid = leerPid(ruta);

    if (pid === null) {
        return true;
    }

    if (pid === process.pid) {
        return false;
    }

    if (!procesoVivo(pid)) {
        return true;
    }

    return !esProcesoDelAgente(pid);

}

function crearLock(ruta = RUTA_LOCK) {

    if (fs.existsSync(ruta)) {

        if (!esLockObsoleto(ruta)) {

            console.log(
                "⚠️ ServerHub Agent ya está ejecutándose"
            );

            process.exit(1);

        }

        try {

            fs.unlinkSync(ruta);

        } catch (error) {

            console.log(
                `⚠️ No se pudo limpiar el lock ${ruta}: ${error.message}`
            );

            process.exit(1);

        }

    }

    fs.mkdirSync(
        path.dirname(ruta),
        { recursive: true }
    );

    fs.writeFileSync(
        ruta,
        process.pid.toString()
    );

    const limpiarLock = () => {

        if (fs.existsSync(ruta)) {
            fs.unlinkSync(ruta);
        }

    };

    process.on("exit", limpiarLock);

    process.on("SIGINT", () => {

        limpiarLock();

        process.exit();

    });

    process.on("SIGTERM", () => {

        limpiarLock();

        process.exit();

    });

}

module.exports = {
    crearLock,
    esLockObsoleto,
    esProcesoDelAgente,
    leerPid,
    procesoVivo,
    RUTA_LOCK
};
