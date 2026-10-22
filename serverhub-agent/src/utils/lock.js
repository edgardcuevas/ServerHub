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

    return !procesoVivo(pid);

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
    leerPid,
    procesoVivo,
    RUTA_LOCK
};
