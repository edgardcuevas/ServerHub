/**
 * Registro de streams activos.
 *
 * Transfer y upload comparten la misma mecanica: una entrada por
 * transferencia, un timeout de arranque y una marca de stream
 * iniciado. La implementacion vive detras de esta interfaz para
 * poder sustituirla (por ejemplo, con estado compartido) sin
 * tocar los controladores.
 */
const logger = require("../utils/logger");

const DEFAULT_TTL_MS = 60 * 60 * 1000;
const DEFAULT_SWEEP_MS = 60 * 1000;

function positivo(valor, respaldo) {

    return (
        Number.isInteger(valor) &&
        valor > 0
    )
        ? valor
        : respaldo;

}

function createStreamRegistry({
    ttlMs = DEFAULT_TTL_MS,
    sweepIntervalMs = DEFAULT_SWEEP_MS,
    now = Date.now,
    onExpire = null,
    autoSweep = true
} = {}) {

    const duracion =
        positivo(ttlMs, DEFAULT_TTL_MS);

    const intervalo =
        positivo(
            sweepIntervalMs,
            DEFAULT_SWEEP_MS
        );

    const entradas = new Map();

    let sweeper = null;

    function expirar(id, entrada) {

        entradas.delete(id);

        if (entrada.timeout) {

            clearTimeout(entrada.timeout);

        }

        if (typeof onExpire === "function") {

            try {

                onExpire(entrada.value);

            } catch (error) {

                logger.error(
                    "Error liberando un stream expirado"
                );

            }

        }

    }

    /**
     * La limpieza es perezosa en cada operacion y, ademas,
     * periodica: una conexion abandonada no vuelve a llamar al
     * registro, asi que sin el barrido no se liberaria nunca.
     */
    function prune() {

        const current = now();

        for (
            const [id, entrada] of entradas
        ) {

            if (entrada.expiresAt <= current) {

                expirar(id, entrada);

            }

        }

    }

    function register(id, value) {

        prune();

        if (entradas.has(id)) {
            return false;
        }

        entradas.set(
            id,
            {
                value,
                timeout: null,
                started: false,
                expiresAt: now() + duracion
            }
        );

        return true;

    }

    function get(id) {

        prune();

        const entrada =
            entradas.get(id);

        return entrada
            ? entrada.value
            : null;

    }

    function touch(id) {

        prune();

        const entrada =
            entradas.get(id);

        if (!entrada) {
            return false;
        }

        entrada.expiresAt =
            now() + duracion;

        return true;

    }

    function setEntryTimeout(id, timeout) {

        const entrada =
            entradas.get(id);

        if (!entrada) {
            return false;
        }

        entrada.timeout = timeout;

        return true;

    }

    /**
     * `rejectRestart` distingue los dos flujos: una descarga no
     * debe reiniciarse, pero repetir la marca no es un error;
     * una subida repetida si es un conflicto.
     */
    function markStarted(
        id,
        { rejectRestart = true } = {}
    ) {

        prune();

        const entrada =
            entradas.get(id);

        if (!entrada) {
            return false;
        }

        if (
            entrada.started &&
            rejectRestart
        ) {
            return false;
        }

        entrada.started = true;

        entrada.expiresAt =
            now() + duracion;

        if (entrada.timeout) {

            clearTimeout(entrada.timeout);

            entrada.timeout = null;

        }

        return true;

    }

    function isStarted(id) {

        const entrada =
            entradas.get(id);

        return Boolean(
            entrada &&
            entrada.started
        );

    }

    function remove(id) {

        const entrada =
            entradas.get(id);

        if (!entrada) {
            return false;
        }

        if (entrada.timeout) {

            clearTimeout(entrada.timeout);

        }

        entradas.delete(id);

        return true;

    }

    function size() {

        prune();

        return entradas.size;

    }

    function clear() {

        for (
            const entrada of entradas.values()
        ) {

            if (entrada.timeout) {

                clearTimeout(entrada.timeout);

            }

        }

        entradas.clear();

    }

    function stop() {

        if (sweeper) {

            clearInterval(sweeper);

            sweeper = null;

        }

    }

    if (autoSweep) {

        sweeper = setInterval(
            prune,
            intervalo
        );

        /* No debe mantener vivo el proceso solo por el barrido. */
        if (
            typeof sweeper.unref ===
            "function"
        ) {

            sweeper.unref();

        }

    }

    return {
        register,
        get,
        touch,
        setEntryTimeout,
        markStarted,
        isStarted,
        remove,
        size,
        clear,
        prune,
        stop,
        ttlMs: duracion
    };

}

module.exports = {
    DEFAULT_TTL_MS,
    DEFAULT_SWEEP_MS,
    createStreamRegistry
};
