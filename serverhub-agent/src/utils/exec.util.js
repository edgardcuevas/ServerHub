const {
    spawn
} = require("child_process");

/**
 * Ejecuta un programa sin shell y va entregando cada linea de
 * stdout/stderr mientras corre.
 *
 * `execFile` no sirve aqui: devuelve toda la salida al terminar, y
 * una instalacion de Docker puede tardar minutos sin que el panel
 * sepa nada. Tampoco se usa `shell: true`: los argumentos van como
 * array y ningun dato del panel se interpola en una linea de
 * comandos.
 */
const MAX_SALIDA_RETENIDA = 64 * 1024;

/** Texto legible del limite aplicado ("90 s", "20 min"). */
function formatearLimite(timeoutMs) {

    const minutos =
        Math.round(timeoutMs / 60000);

    if (minutos >= 1) {
        return `${minutos} min`;
    }

    return `${Math.max(1, Math.round(timeoutMs / 1000))} s`;

}

function ejecutarConProgreso({
    comando,
    args = [],
    env = {},
    cwd,
    timeoutMs = 20 * 60 * 1000,
    onLine = () => {}
}) {

    return new Promise((resolve, reject) => {

        let hijo;

        try {

            hijo = spawn(
                comando,
                args,
                {
                    cwd,
                    env: {
                        ...process.env,
                        ...env
                    },
                    stdio: [
                        "ignore",
                        "pipe",
                        "pipe"
                    ]
                }
            );

        } catch (error) {

            reject(error);
            return;

        }

        let salida = "";
        let salidaError = "";
        let terminado = false;
        let agotado = false;

        const restos = {
            stdout: "",
            stderr: ""
        };

        const temporizador = timeoutMs > 0
            ? setTimeout(() => {

                agotado = true;

                hijo.kill("SIGTERM");

                setTimeout(() => {

                    if (!terminado) {
                        hijo.kill("SIGKILL");
                    }

                }, 5000).unref?.();

            }, timeoutMs)
            : null;

        temporizador?.unref?.();

        function entregar(stream, linea) {

            try {
                onLine(stream, linea);
            } catch {
                // Un fallo del consumidor no debe matar el comando.
            }

        }

        function procesar(stream, chunk) {

            const texto = chunk.toString();

            salida += texto;

            if (salida.length > MAX_SALIDA_RETENIDA) {
                salida = salida.slice(-MAX_SALIDA_RETENIDA);
            }

            if (stream === "stderr") {
                salidaError += texto;
            }

            restos[stream] += texto;

            const partes = restos[stream].split("\n");

            restos[stream] = partes.pop();

            for (const linea of partes) {
                entregar(stream, linea.replace(/\r$/, ""));
            }

        }

        function volcarRestos(stream) {

            if (restos[stream] === "") {
                return;
            }

            entregar(
                stream,
                restos[stream].replace(/\r$/, "")
            );

            restos[stream] = "";

        }

        hijo.stdout.on("data", chunk => procesar("stdout", chunk));
        hijo.stderr.on("data", chunk => procesar("stderr", chunk));

        hijo.on("error", error => {

            terminado = true;

            if (temporizador) {
                clearTimeout(temporizador);
            }

            error.stdout = salida;
            error.stderr = salidaError;
            reject(error);

        });

        hijo.on("close", code => {

            terminado = true;

            if (temporizador) {
                clearTimeout(temporizador);
            }

            volcarRestos("stdout");
            volcarRestos("stderr");

            if (agotado) {

                const error = new Error(
                    `Tiempo de espera agotado tras ${formatearLimite(timeoutMs)} ejecutando ${comando}`
                );

                error.timedOut = true;
                error.stdout = salida;
                error.stderr = salidaError;
                reject(error);
                return;

            }

            if (code !== 0) {

                const error = new Error(
                    `${comando} terminó con código ${code}`
                );

                error.exitCode = code;
                error.stdout = salida;
                error.stderr = salidaError;
                reject(error);
                return;

            }

            resolve({
                stdout: salida,
                exitCode: code
            });

        });

    });

}

module.exports = {
    ejecutarConProgreso,
    formatearLimite
};
