/**
 * Almacen de nonces de un solo uso.
 *
 * `consume` debe ser atomico: dos peticiones con el mismo nonce no
 * pueden pasar las dos. La implementacion en memoria lo cumple sin
 * await entre comprobar y guardar. Una implementacion distribuida
 * (Redis `SET NX`) puede devolver promesas y encaja en la misma
 * interfaz.
 */
const DEFAULT_TTL_MS = 30000;

function createInMemoryNonceStore({
    ttlMs = DEFAULT_TTL_MS,
    now = Date.now
} = {}) {

    const usedNonces = new Map();

    function prune(current = now()) {

        for (
            const [nonce, expiresAt] of usedNonces
        ) {

            if (expiresAt <= current) {

                usedNonces.delete(nonce);

            }

        }

    }

    return {

        consume(nonce) {

            const current = now();

            prune(current);

            if (usedNonces.has(nonce)) {
                return false;
            }

            usedNonces.set(
                nonce,
                current + ttlMs
            );

            return true;

        },

        has(nonce) {

            prune();

            return usedNonces.has(nonce);

        },

        clear() {

            usedNonces.clear();

        },

        size() {

            prune();

            return usedNonces.size;

        }

    };

}

let store =
    createInMemoryNonceStore();

function validarStore(candidate) {

    return (
        candidate &&
        typeof candidate.consume ===
            "function"
    );

}

function getNonceStore() {

    return store;

}

/**
 * Permite sustituir el almacen por otra implementacion (Redis,
 * memoria compartida) sin tocar a quien autentica.
 */
function setNonceStore(candidate) {

    if (!validarStore(candidate)) {

        throw new TypeError(
            "El almacen de nonces debe implementar consume()"
        );

    }

    store = candidate;

}

function consumeNonce(nonce) {

    return store.consume(nonce);

}

function resetNonceStore() {

    store = createInMemoryNonceStore();

}

module.exports = {
    DEFAULT_TTL_MS,
    createInMemoryNonceStore,
    getNonceStore,
    setNonceStore,
    resetNonceStore,
    consumeNonce
};
