const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
    beforeEach,
    afterEach,
    test
} = require("node:test");

const logger = require(
    "../../../src/utils/logger"
);

const SRC = path.resolve(
    __dirname,
    "..",
    "..",
    "..",
    "src"
);

const NIVEL_ORIGINAL =
    process.env.LOG_LEVEL;

async function capturandoConsola(accion) {

    const registros = {
        log: [],
        warn: [],
        error: []
    };

    const originales = {
        log: console.log,
        warn: console.warn,
        error: console.error
    };

    console.log = linea =>
        registros.log.push(linea);

    console.warn = linea =>
        registros.warn.push(linea);

    console.error = linea =>
        registros.error.push(linea);

    try {

        await accion();

        return registros;

    } finally {

        console.log = originales.log;
        console.warn = originales.warn;
        console.error = originales.error;

    }

}

function entradas(registros) {

    return Object.values(registros)
        .flat()
        .map(linea => JSON.parse(linea));

}

beforeEach(() => {

    process.env.LOG_LEVEL = "debug";

});

afterEach(() => {

    if (NIVEL_ORIGINAL === undefined) {

        delete process.env.LOG_LEVEL;

    } else {

        process.env.LOG_LEVEL =
            NIVEL_ORIGINAL;

    }

});

test(
    "escribe JSON con timestamp, nivel, mensaje y contexto",
    async () => {

        const registros =
            await capturandoConsola(() => {

                logger.info(
                    "Servidor iniciado",
                    {
                        puerto: 3000
                    }
                );

            });

        assert.equal(
            registros.log.length,
            1
        );

        const entrada =
            JSON.parse(registros.log[0]);

        assert.equal(
            entrada.level,
            "info"
        );

        assert.equal(
            entrada.message,
            "Servidor iniciado"
        );

        assert.deepEqual(
            entrada.context,
            {
                puerto: 3000
            }
        );

        assert.ok(
            !Number.isNaN(
                Date.parse(entrada.timestamp)
            ),
            "el timestamp debe ser ISO"
        );

    }
);

test(
    "error y warn van a stderr; info y debug a stdout",
    async () => {

        const registros =
            await capturandoConsola(() => {

                logger.debug("detalle");
                logger.info("normal");
                logger.warn("aviso");
                logger.error("fallo");

            });

        assert.deepEqual(
            entradas(registros)
                .map(entrada => entrada.level),
            [
                "debug",
                "info",
                "warn",
                "error"
            ]
        );

        assert.deepEqual(
            registros.log.map(
                linea => JSON.parse(linea).level
            ),
            [
                "debug",
                "info"
            ]
        );

        assert.deepEqual(
            registros.error.map(
                linea => JSON.parse(linea).level
            ),
            [
                "warn",
                "error"
            ]
        );

        assert.equal(
            registros.warn.length,
            0
        );

    }
);

test(
    "LOG_LEVEL filtra los niveles mas bajos",
    async () => {

        process.env.LOG_LEVEL = "warn";

        const registros =
            await capturandoConsola(() => {

                logger.debug("detalle");
                logger.info("normal");
                logger.warn("aviso");
                logger.error("fallo");

            });

        assert.deepEqual(
            entradas(registros)
                .map(entrada => entrada.level),
            [
                "warn",
                "error"
            ]
        );

    }
);

test(
    "un LOG_LEVEL invalido cae en info, no silencia",
    async () => {

        process.env.LOG_LEVEL = "verbose";

        const registros =
            await capturandoConsola(() => {

                logger.debug("detalle");
                logger.info("normal");

            });

        assert.deepEqual(
            entradas(registros)
                .map(entrada => entrada.level),
            ["info"]
        );

    }
);

test(
    "serializa Error y sobrevive a un contexto circular",
    async () => {

        const error =
            new Error("fallo de prueba");
        error.code = "E_TEST";

        const circular = {
            nombre: "circular"
        };
        circular.self = circular;

        const registros =
            await capturandoConsola(() => {

                logger.error(
                    "fallo con contexto",
                    error
                );

                logger.error(
                    "contexto circular",
                    circular
                );

            });

        const primera =
            JSON.parse(registros.error[0]);

        assert.equal(
            primera.context.error.message,
            "fallo de prueba"
        );

        assert.equal(
            primera.context.error.code,
            "E_TEST"
        );

        const segunda =
            JSON.parse(registros.error[1]);

        assert.equal(
            segunda.message,
            "contexto circular"
        );

        assert.equal(
            segunda.context,
            "[contexto no serializable]"
        );

    }
);

test(
    "solo logger.js usa console directamente en src",
    () => {

        const recorrer = directorio => {

            const encontrados = [];

            for (
                const entrada of
                fs.readdirSync(
                    directorio,
                    {
                        withFileTypes: true
                    }
                )
            ) {

                const completa =
                    path.join(
                        directorio,
                        entrada.name
                    );

                if (entrada.isDirectory()) {

                    encontrados.push(
                        ...recorrer(completa)
                    );

                    continue;

                }

                if (!entrada.name.endsWith(".js")) {
                    continue;
                }

                if (
                    entrada.name === "logger.js"
                ) {
                    continue;
                }

                const contenido =
                    fs.readFileSync(
                        completa,
                        "utf8"
                    );

                if (
                    /console\.(log|error|warn|info|debug)/
                        .test(contenido)
                ) {

                    encontrados.push(
                        path.relative(SRC, completa)
                    );

                }

            }

            return encontrados;

        };

        assert.deepEqual(
            recorrer(SRC),
            [],
            "usa utils/logger.js en vez de console"
        );

    }
);
