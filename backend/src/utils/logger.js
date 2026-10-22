const LEVELS = Object.freeze({
    error: 0,
    warn: 1,
    info: 2,
    debug: 3
});

const DEFAULT_LEVEL = "info";

/**
 * Se lee en cada llamada para que `LOG_LEVEL` pueda cambiarse
 * sin reiniciar en pruebas y herramientas. Un valor invalido
 * cae en `info`: un error de tecleo no debe silenciar el log.
 */
function nivelActual() {

    const valor =
        String(
            process.env.LOG_LEVEL ||
            DEFAULT_LEVEL
        ).toLowerCase();

    return Object.prototype.hasOwnProperty.call(
        LEVELS,
        valor
    )
        ? valor
        : DEFAULT_LEVEL;

}

function serializarError(error) {

    return {
        name: error.name,
        message: error.message,
        ...(error.code ? { code: error.code } : {}),
        ...(error.stack ? { stack: error.stack } : {})
    };

}

/**
 * JSON.stringify convierte un Error en `{}` y falla con un
 * objeto circular. El contexto se normaliza para que el log
 * siga siendo util y no tumbe al proceso que intenta loguear.
 */
function normalizarContexto(contexto) {

    if (contexto instanceof Error) {

        return {
            error: serializarError(contexto)
        };

    }

    if (
        contexto &&
        typeof contexto === "object"
    ) {

        const normalizado = {};

        for (
            const [clave, valor] of
            Object.entries(contexto)
        ) {

            normalizado[clave] =
                valor instanceof Error
                    ? serializarError(valor)
                    : (
                        typeof valor === "bigint"
                            ? valor.toString()
                            : valor
                    );

        }

        return normalizado;

    }

    return { value: contexto };

}

function serializar(entrada) {

    try {

        return JSON.stringify(entrada);

    } catch {

        return JSON.stringify({
            timestamp: entrada.timestamp,
            level: entrada.level,
            message: entrada.message,
            context: "[contexto no serializable]"
        });

    }

}

function escribir(nivel, mensaje, contexto) {

    if (
        LEVELS[nivel] >
        LEVELS[nivelActual()]
    ) {

        return;

    }

    const entrada = {
        timestamp: new Date().toISOString(),
        level: nivel,
        message: String(mensaje)
    };

    if (contexto !== undefined) {

        entrada.context =
            normalizarContexto(contexto);

    }

    const linea = serializar(entrada);

    if (
        nivel === "error" ||
        nivel === "warn"
    ) {

        console.error(linea);

    } else {

        console.log(linea);

    }

}

const logger = Object.freeze({
    error: (mensaje, contexto) =>
        escribir("error", mensaje, contexto),

    warn: (mensaje, contexto) =>
        escribir("warn", mensaje, contexto),

    info: (mensaje, contexto) =>
        escribir("info", mensaje, contexto),

    debug: (mensaje, contexto) =>
        escribir("debug", mensaje, contexto)
});

module.exports = logger;
