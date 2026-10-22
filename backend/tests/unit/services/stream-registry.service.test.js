/**
 * Registro generico de streams: entradas, timeout de arranque,
 * expiracion y liberacion de recursos.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    DEFAULT_TTL_MS,
    createStreamRegistry
} = require(
    "../../../src/services/stream-registry.service"
);

test(
    "register rechaza un id duplicado",
    () => {

        const registry =
            createStreamRegistry({
                autoSweep: false
            });

        assert.equal(
            registry.register("a", { n: 1 }),
            true
        );

        assert.equal(
            registry.register("a", { n: 2 }),
            false
        );

        assert.deepEqual(
            registry.get("a"),
            { n: 1 }
        );

        registry.stop();

    }
);

test(
    "get devuelve null si la entrada no existe",
    () => {

        const registry =
            createStreamRegistry({
                autoSweep: false
            });

        assert.equal(
            registry.get("ausente"),
            null
        );

        assert.equal(
            registry.remove("ausente"),
            false
        );

        assert.equal(
            registry.setEntryTimeout(
                "ausente",
                setTimeout(() => {}, 1)
            ),
            false
        );

        registry.stop();

    }
);

test(
    "touch aplaza la expiracion",
    () => {

        let ahora = 1000;

        const registry =
            createStreamRegistry({
                ttlMs: 100,
                now: () => ahora,
                autoSweep: false
            });

        registry.register("a", "valor");

        ahora = 1090;

        assert.equal(
            registry.touch("a"),
            true
        );

        ahora = 1150;

        assert.equal(
            registry.get("a"),
            "valor"
        );

        ahora = 1191;

        assert.equal(
            registry.get("a"),
            null
        );

        registry.stop();

    }
);

test(
    "expirar llama a onExpire con el valor",
    () => {

        let ahora = 0;
        const expirados = [];

        const registry =
            createStreamRegistry({
                ttlMs: 10,
                now: () => ahora,
                autoSweep: false,
                onExpire: (valor) =>
                    expirados.push(valor)
            });

        registry.register("a", "recurso");

        ahora = 11;

        registry.prune();

        assert.deepEqual(
            expirados,
            ["recurso"]
        );

        assert.equal(registry.size(), 0);

        registry.stop();

    }
);

test(
    "un fallo de onExpire no rompe el barrido",
    () => {

        let ahora = 0;

        const registry =
            createStreamRegistry({
                ttlMs: 10,
                now: () => ahora,
                autoSweep: false,
                onExpire: () => {

                    throw new Error("fallo");

                }
            });

        registry.register("a", "recurso");
        registry.register("b", "otro");

        ahora = 11;

        assert.doesNotThrow(
            () => registry.prune()
        );

        assert.equal(registry.size(), 0);

        registry.stop();

    }
);

test(
    "markStarted limpia el timeout y respeta rejectRestart",
    () => {

        const registry =
            createStreamRegistry({
                autoSweep: false
            });

        let disparos = 0;

        const timeout =
            setTimeout(
                () => disparos++,
                5
            );

        registry.register("a", "valor");
        registry.setEntryTimeout("a", timeout);

        assert.equal(
            registry.markStarted("a"),
            true
        );

        assert.equal(
            registry.markStarted("a"),
            false
        );

        assert.equal(
            registry.isStarted("a"),
            true
        );

        return new Promise(
            resolver => {

                setTimeout(
                    () => {

                        assert.equal(
                            disparos,
                            0,
                            "el timeout de arranque debe cancelarse"
                        );

                        registry.stop();
                        resolver();

                    },
                    20
                );

            }
        );

    }
);

test(
    "rejectRestart desactivado permite repetir la marca",
    () => {

        const registry =
            createStreamRegistry({
                autoSweep: false
            });

        registry.register("a", "valor");

        assert.equal(
            registry.markStarted("a", {
                rejectRestart: false
            }),
            true
        );

        assert.equal(
            registry.markStarted("a", {
                rejectRestart: false
            }),
            true
        );

        registry.stop();

    }
);

test(
    "remove limpia el timeout pendiente",
    () => {

        const registry =
            createStreamRegistry({
                autoSweep: false
            });

        let disparos = 0;

        const timeout =
            setTimeout(
                () => disparos++,
                5
            );

        registry.register("a", "valor");
        registry.setEntryTimeout("a", timeout);

        assert.equal(
            registry.remove("a"),
            true
        );

        return new Promise(
            resolver => {

                setTimeout(
                    () => {

                        assert.equal(disparos, 0);
                        registry.stop();
                        resolver();

                    },
                    20
                );

            }
        );

    }
);

test(
    "el barrido periodico libera entradas abandonadas",
    async () => {

        let ahora = 0;

        const registry =
            createStreamRegistry({
                ttlMs: 10,
                sweepIntervalMs: 5,
                now: () => ahora
            });

        registry.register("a", "valor");

        ahora = 11;

        await new Promise(
            resolver =>
                setTimeout(resolver, 30)
        );

        assert.equal(
            registry.get("a"),
            null
        );

        registry.stop();

    }
);

test(
    "valores de TTL invalidos usan el respaldo",
    () => {

        const registry =
            createStreamRegistry({
                ttlMs: -1,
                sweepIntervalMs: "x",
                autoSweep: false
            });

        assert.equal(
            registry.ttlMs,
            DEFAULT_TTL_MS
        );

        registry.stop();

    }
);
