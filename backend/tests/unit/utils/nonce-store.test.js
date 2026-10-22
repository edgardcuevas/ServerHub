/**
 * El nonce es de un solo uso. La interfaz se puede sustituir
 * por un almacen compartido sin tocar la autenticacion.
 */

const {
    test,
    afterEach
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    DEFAULT_TTL_MS,
    createInMemoryNonceStore,
    getNonceStore,
    setNonceStore,
    resetNonceStore,
    consumeNonce
} = require(
    "../../../src/utils/nonce-store"
);

afterEach(() => {

    resetNonceStore();

});

test(
    "consume acepta el nonce una vez y rechaza la reutilizacion",
    () => {

        const store =
            createInMemoryNonceStore();

        assert.equal(
            store.consume("a".repeat(32)),
            true
        );

        assert.equal(
            store.consume("a".repeat(32)),
            false
        );

        assert.equal(
            store.consume("b".repeat(32)),
            true
        );

    }
);

test(
    "dos consumos simultaneos solo dejan pasar uno",
    () => {

        const store =
            createInMemoryNonceStore();

        const resultados = [
            store.consume("c".repeat(32)),
            store.consume("c".repeat(32))
        ];

        assert.deepEqual(
            resultados,
            [true, false]
        );

    }
);

test(
    "el nonce vuelve a valer tras el TTL",
    () => {

        let ahora = 1_000_000;

        const store =
            createInMemoryNonceStore({
                ttlMs: 100,
                now: () => ahora
            });

        assert.equal(
            store.consume("d".repeat(32)),
            true
        );

        ahora += 99;

        assert.equal(
            store.consume("d".repeat(32)),
            false
        );

        ahora += 2;

        assert.equal(
            store.consume("d".repeat(32)),
            true
        );

    }
);

test(
    "size descarta los nonces caducados",
    () => {

        let ahora = 0;

        const store =
            createInMemoryNonceStore({
                ttlMs: 10,
                now: () => ahora
            });

        store.consume("e".repeat(32));
        store.consume("f".repeat(32));

        assert.equal(store.size(), 2);

        ahora = 11;

        assert.equal(store.size(), 0);

    }
);

test(
    "el TTL por defecto cubre la ventana de firma",
    () => {

        assert.equal(
            DEFAULT_TTL_MS,
            30000
        );

    }
);

test(
    "consumeNonce usa el almacen global",
    async () => {

        assert.equal(
            await consumeNonce("1".repeat(32)),
            true
        );

        assert.equal(
            await consumeNonce("1".repeat(32)),
            false
        );

    }
);

test(
    "setNonceStore permite sustituir la implementacion",
    async () => {

        const llamadas = [];

        setNonceStore({
            consume: async (nonce) => {

                llamadas.push(nonce);

                return true;

            }
        });

        assert.equal(
            await consumeNonce("2".repeat(32)),
            true
        );

        assert.deepEqual(
            llamadas,
            ["2".repeat(32)]
        );

        assert.equal(
            typeof getNonceStore().consume,
            "function"
        );

    }
);

test(
    "setNonceStore rechaza un objeto sin consume",
    () => {

        assert.throws(
            () => setNonceStore({}),
            TypeError
        );

        assert.throws(
            () => setNonceStore(null),
            TypeError
        );

    }
);
