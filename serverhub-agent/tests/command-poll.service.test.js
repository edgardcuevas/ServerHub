/**
 * Polling de comandos del agente.
 *
 * El agente no tenia ninguna prueba: su script "test" era un
 * placeholder que terminaba en error. Estas son las primeras,
 * y son estructurales, no de comportamiento: verifican
 * constantes y forma del modulo leyendo el fuente, sin
 * necesitar backend ni token.
 *
 * Fijan tres decisiones que pueden deshacerse sin que nadie se
 * entere: que el polling sea de 10 segundos y no de 1, que no
 * vuelva a divergir de la documentacion, y que la funcion
 * consultarComandos() no regrese.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("node:fs");

const path =
    require("node:path");

/**
 * Raiz del agente. Este fichero vive en serverhub-agent/tests:
 * subir un nivel llega a serverhub-agent, subir dos al repositorio,
 * donde no existe src/.
 */
const RAIZ =
    path.resolve(
        __dirname,
        ".."
    );

/**
 * Raiz del repositorio, donde viven README.md y
 * ARCHITECTURE.md.
 */
const RAIZ_REPO =
    path.resolve(
        RAIZ,
        ".."
    );

const POLL_PATH =
    path.join(
        RAIZ,
        "src",
        "services",
        "command-poll.service.js"
    );

function leerPoll() {

    return fs.readFileSync(
        POLL_PATH,
        "utf8"
    );

}

/**
 * Devuelve el valor numerico de una constante declarada en
 * varias lineas, como "const X =\n    10000;".
 */
function leerConstante(
    fuente,
    nombre
) {

    const patron = new RegExp(
        `const\\s+${nombre}\\s*=\\s*` +
        `([0-9]+)\\s*;`
    );

    const coincidencia =
        fuente.match(patron);

    assert.ok(
        coincidencia,
        `no se encuentra ${nombre} en ` +
        "command-poll.service.js"
    );

    return Number(
        coincidencia[1]
    );

}

test(
    "el polling de comandos es de 1 segundo",
    async () => {

        const fuente =
            leerPoll();

        const intervalo =
            leerConstante(
                fuente,
                "COMMAND_POLL_INTERVAL"
            );

        assert.equal(
            intervalo,
            1000,
            "el usuario navega por carpetas " +
            "y servicios a traves de este " +
            "bucle: con mas espera se nota"
        );

    }
);

test(
    "el polling coincide con lo que dice la documentacion",
    async () => {

        /**
         * La documentacion decia 10 segundos mientras el codigo
         * hacia 1. Este test impide que vuelvan a divergir, en
         * cualquier direccion.
         *
         * Con un segundo el singular importa: "cada segundo",
         * no "cada 1 segundos". Se aceptan las dos formas para
         * no atar la prueba a como este redactado.
         */
        const fuente =
            leerPoll();

        const intervalo =
            leerConstante(
                fuente,
                "COMMAND_POLL_INTERVAL"
            );

        const segundos =
            intervalo / 1000;

        const formas = [
            `cada ${segundos} segundos`,
            `cada ${segundos} seg`,
            `${segundos} segundos`
        ];

        if (segundos === 1) {
            formas.push(
                "cada segundo",
                "cada 1 segundo"
            );
        }

        for (
            const documento of
            [
                "README.md",
                "ARCHITECTURE.md"
            ]
        ) {

            const texto =
                fs.readFileSync(
                    path.join(
                        RAIZ_REPO,
                        documento
                    ),
                    "utf8"
                );

            const menciona =
                formas.some(
                    f => texto.includes(f)
                );

            assert.ok(
                menciona,
                `${documento} no menciona ` +
                `que el polling de comandos ` +
                `es de ${segundos} segundo(s): ` +
                "la documentacion esta " +
                "desactualizada respecto al " +
                "codigo"
            );

        }

    }
);

test(
    "no existe la funcion de polling que nadie llamaba",
    async () => {

        const fuente =
            leerPoll();

        assert.ok(
            !fuente.includes(
                "async function consultarComandos()"
            ),
            "consultarComandos() sigue " +
            "definida y no la llama nadie"
        );

        assert.ok(
            fuente.includes(
                "consultarComandosBatch"
            ),
            "la que si se usa debe " +
            "seguir presente"
        );

    }
);

test(
    "el polling usa la ruta por lotes, no la de una sola orden",
    async () => {

        const fuente =
            leerPoll();

        assert.ok(
            fuente.includes(
                "/api/agent/commands/pending-batch"
            ),
            "el agente debe seguir " +
            "usando la ruta por lotes"
        );

    }
);

test(
    "el modulo exporta unicamente el arranque del polling",
    async () => {

        const fuente =
            leerPoll();

        const bloque =
            fuente.slice(
                fuente.lastIndexOf(
                    "module.exports"
                )
            );

        assert.match(
            bloque,
            /iniciarPollingComandos/
        );

        /**
         * Si exportar consultarComandos no seria codigo
         * muerto, seria codigoDisposed y alguien lo usaria.
         */
        assert.ok(
            !bloque.includes(
                "consultarComandos,"
            ),
            "consultarComandos no debe " +
            "exportarse: asi no puede " +
            "volver a usarse por accidente"
        );

    }
);

test(
    "todos los ficheros del agente tienen sintaxis valida",
    async () => {

        /**
         * El agente no tiene compilador que lo compruebe: si
         * un fichero se rompea, el fallo aparece en el
         * servidor donde este desplegado. new Function solo
         * valida la sintaxis del cuerpo, que es lo unico que
         * se puede comprobar sin ejecutarlo.
         */
        const recorrer = (
            directorio
        ) => {

            const ficheros = [];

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

                if (
                    entrada.isDirectory()
                ) {

                    ficheros.push(
                        ...recorrer(completa)
                    );

                    continue;

                }

                if (
                    /\.js$/.test(
                        entrada.name
                    )
                ) {

                    ficheros.push(
                        completa
                    );

                }

            }

            return ficheros;

        };

        const rotos = [];

        for (
            const completa of
            recorrer(
                path.join(
                    RAIZ,
                    "src"
                )
            )
        ) {

            const fuente =
                fs.readFileSync(
                    completa,
                    "utf8"
                );

            try {

                new Function(
                    fuente
                );

            } catch (error) {

                rotos.push(
                    `${path.relative(RAIZ, completa)}: ` +
                    error.message
                );

            }

        }

        assert.deepEqual(
            rotos,
            [],
            "ficheros con sintaxis rota: " +
            rotos.join(" | ")
        );

    }
);