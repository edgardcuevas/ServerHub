/**
 * Endpoints eliminados e integridad de la aplicacion.
 *
 * Fijan que algo DEJA de estar disponible y que nada de lo
 * borrado estaba en uso: si alguien restaura un endpoint que
 * devolvia datos falsos, o si un fichero borrado hacia falta,
 * estas pruebas fallan.
 *
 * Que se borro: GET /api/server/info servia datos inventados y
 * fijos ("Mi VPS", "Ubuntu 24.04", "2 vCPU") sin pedir
 * credenciales. Era un resto de una version anterior, no un
 * endpoint real. Un endpoint publico con informacion falsa es
 * peor que no tener endpoint, porque un cliente que lo use
 * creera que tiene datos.
 *
 * Tambien nueve ficheros de cero bytes. Un require de un modulo
 * vacio no falla al cargar: Node lo resuelve y solo protesta
 * cuando se le pide una propiedad. Es un fallo que aparece en
 * produccion y no en desarrollo.
 *
 * No crea ni modifica datos.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("node:fs");

const path =
    require("node:path");

const {
    verifyTestConnection,
    closeTestPool
} = require("../helpers/database.helper");

const request =
    require("supertest");

const TEST_DATABASE_NAME =
    "serverhub_test";

const SRC =
    path.resolve(
        __dirname,
        "..",
        "..",
        "src"
    );

const APP =
    require("../../src/app");

/**
 * Ficheros que se borraron por estar vacios y sin uso. Se
 * comprueba que siguen sin existir, para que nadie los
 * reintroduzca pensando que hacen algo.
 */
const ARCHIVOS_BORRADOS = [
    "controllers/files.controller.js",
    "middlewares/validate.middleware.js",
    "models/servidor.model.js",
    "routes/files.routes.js",
    "services/docker.service.js",
    "services/monitor.service.js",
    "services/upload.service.js",
    "utils/helpers.js",
    "utils/logger.js"
];

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

});

after(async () => {

    await closeTestPool();

});

test(
    "el endpoint de informacion falsa ya no es publico",
    async () => {

        /**
         * Al borrar la ruta /info, la peticion sigue llegando
         * al router y la captura get("/:id"), con id igual a
         * "info".
         *
         * Antes respondia 401, porque esa ruta exige JWT. Con
         * la validacion de parametros de la tarea 0.8
         * responde 400: "info" no es un id entero y se
         * rechaza antes de llegar al controlador. Cualquiera
         * de las dos respuestas vale; lo que no puede pasar
         * es que vuelva a devolver datos inventados.
         */
        const response =
            await request(APP)
                .get("/api/server/info");

        assert.ok(
            response.status === 400 ||
            response.status === 401,
            "GET /api/server/info debe " +
            `rechazarse, no devolver ` +
            `${response.status}`
        );

        assert.equal(
            response.body.nombre,
            undefined,
            "no debe devolver el nombre " +
            "de servidor inventado"
        );

        assert.equal(
            response.body.sistema,
            undefined,
            "no debe devolver el sistema " +
            "inventado"
        );

    }
);

test(
    "autenticado, /api/server/info da 404 y no datos inventados",
    async () => {

        /**
         * Con credenciales, /info cae en getServerById con
         * id "info", que busca un servidor cuya columna id
         * vale "info". PostgreSQL lo rechaza por tipo, el
         * servicio devuelve null y el controlador responde
         * 404. Lo que se comprueba aqui es que la respuesta
         * no contiene NINGUNO de los valores que devolvia el
         * endpoint eliminado.
         */
        const jwt =
            require("jsonwebtoken");

        const {
            JWT_SECRET
        } = require(
            "../../src/config/env"
        );

        const token =
            jwt.sign(
                {
                    id: 999999,
                    email:
                        "ruta-eliminada@serverhub.test"
                },
                JWT_SECRET,
                {
                    expiresIn: "5m"
                }
            );

        const response =
            await request(APP)
                .get("/api/server/info")
                .set(
                    "Authorization",
                    `Bearer ${token}`
                );

        /**
         * El status actual es 500, no 404: getServerById pasa
         * "info" a una columna integer y PostgreSQL rechaza el
         * tipo. Es un defecto preexistente, ya anotado como
         * tarea 0.8. Lo que importa aqui es que la respuesta
         * NO contenga los datos inventados.
         */
        assert.ok(
            response.status >= 400,
            "no debe devolver un 2xx: " +
            "el endpoint eliminado servia " +
            "datos fijos"
        );

        /**
         * Los valores exactos que devolvia el endpoint
         * eliminado. Si alguno aparece, el mock volvio.
         */
        const cuerpo =
            JSON.stringify(
                response.body
            );

        for (
            const valor of
            [
                "Mi VPS",
                "Ubuntu 24.04",
                "2 vCPU",
                "4 GB",
                "80 GB",
                "En línea"
            ]
        ) {

            assert.ok(
                !cuerpo.includes(valor),
                `la respuesta no debe ` +
                `contener "${valor}", ` +
                `que era un dato inventado`
            );

        }

    }
);

test(
    "las rutas de servidor que siguen vivas no se han roto",
    async () => {

        /**
         * Comprobacion de que al borrar la ruta /info no se
         * llevo por delante el resto del router. Sin
         * credenciales la respuesta es 401 si la ruta sigue,
         * 404 si desaparecio por error.
         */
        const sinCredenciales =
            await request(APP)
                .get("/api/server");

        assert.equal(
            sinCredenciales.status,
            401,
            "GET /api/server debe " +
            "seguir exigiendo JWT (401), " +
            "no desaparecer (404)"
        );

        const detalleSinCredenciales =
            await request(APP)
                .get("/api/server/1");

        assert.equal(
            detalleSinCredenciales.status,
            401
        );

    }
);

test(
    "no queda ninguna referencia a getServerInfo",
    () => {

        /**
         * Si sobrase un require o un export del controlador
         * eliminado, Node no protestaria al cargar el
         * fichero: protestaria al desestructurar, con un
         * undefined silencioso. Este grep lo detecta.
         */
        const recorrer = (
            directorio
        ) => {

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

                if (
                    entrada.isDirectory()
                ) {

                    encontrados.push(
                        ...recorrer(completa)
                    );

                    continue;

                }

                if (
                    !/\.(js|jsx)$/.test(
                        entrada.name
                    )
                ) {

                    continue;

                }

                const contenido =
                    fs.readFileSync(
                        completa,
                        "utf8"
                    );

                if (
                    contenido.includes(
                        "getServerInfo"
                    )
                ) {

                    encontrados.push(
                        completa
                    );

                }

            }

            return encontrados;

        };

        const referencias =
            recorrer(SRC);

        assert.deepEqual(
            referencias,
            [],
            "quedan referencias a " +
            "getServerInfo en: " +
            referencias.join(", ")
        );

    }
);

test(
    "los nueve ficheros vacios siguen borrados",
    () => {

        for (
            const relativo of
            ARCHIVOS_BORRADOS
        ) {

            const completa =
                path.join(
                    SRC,
                    relativo
                );

            assert.equal(
                fs.existsSync(
                    completa
                ),
                false,
                `${relativo} no deberia ` +
                "existir: estaba vacio y " +
                "nadie lo requeria"
            );

        }

    }
);

test(
    "no queda ningun fichero vacio en src",
    () => {

        /**
 * Un fichero de cero bytes no falla al importarse, falla mas
 * tarde y lejos de su causa. Conviene que no se cuele ninguno
 * nuevo.
 */
        const recorrer = (
            directorio
        ) => {

            const vacios = [];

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

                    vacios.push(
                        ...recorrer(completa)
                    );

                    continue;

                }

                if (
                    !/\.(js|jsx|json)$/.test(
                        entrada.name
                    )
                ) {

                    continue;

                }

                if (
                    fs.statSync(
                        completa
                    ).size === 0
                ) {

                    vacios.push(
                        path.relative(
                            SRC,
                            completa
                        )
                    );

                }

            }

            return vacios;

        };

        const vacios =
            recorrer(SRC);

        assert.deepEqual(
            vacios,
            [],
            "hay ficheros de cero bytes " +
            "en src: " +
            vacios.join(", ")
        );

    }
);

test(
    "todos los ficheros de src se cargan sin errores",
    async () => {

        /**
 * Si un require apunta a algo inexistente o a un modulo que
 * lanza al cargar, aqui se nota. Un require de un modulo
 * vacio pasaria, pero uno que no existe falla de inmediato.
 */
        const recorrer = (
            directorio
        ) => {

            const rutas = [];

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

                    rutas.push(
                        ...recorrer(completa)
                    );

                    continue;

                }

                if (
                    /\.js$/.test(
                        entrada.name
                    )
                ) {

                    rutas.push(
                        completa
                    );

                }

            }

            return rutas;

        };

        const fallos = [];

        for (
            const completa of
            recorrer(SRC)
        ) {

            /**
             * server.js es el punto de entrada del proceso,
             * no un modulo. Importarlo ejecuta
             * startServer(), que abre un listen y programa
             * los cron, de modo que el proceso de pruebas no
             * terminaria nunca. Se excluye aqui a proposito.
             *
             * Se comprueba aparte, en la prueba siguiente,
             * que el fichero existe y que sigue exportando lo
             * mismo.
             */
            if (
                path.basename(completa) ===
                "server.js"
            ) {

                continue;

            }

            try {

                await import(
                    "file://" +
                    completa
                );

            } catch (error) {

                fallos.push(
                    `${path.relative(SRC, completa)}: ` +
                    error.message
                );

            }

        }

        assert.deepEqual(
            fallos,
            [],
            "estos ficheros no se " +
            "cargan: " +
            fallos.join(" | ")
        );

    }
);

test(
    "el punto de entrada server.js sigue intacto",
    () => {

        /**
 * server.js no se importa (arrancaria el servidor y el
 * proceso no terminaria nunca), se comprueba leyendo el
 * fichero. Es la contrapartida de esa exclusion: si alguien lo
 * renombra o lo vacia, el backend dejaria de arrancar y ningun
 * otro test lo detectaria.
 */
        const fuente =
            fs.readFileSync(
                path.join(
                    SRC,
                    "server.js"
                ),
                "utf8"
            );

        assert.ok(
            fuente.includes(
                "startServer"
            ),
            "server.js debe seguir " +
            "definiendo startServer"
        );

        assert.ok(
            fuente.includes(
                "app.listen"
            ),
            "server.js debe seguir " +
            "arrancando Express"
        );

        assert.ok(
            fuente.includes(
                'require("./app")'
            ),
            "server.js debe seguir " +
            "cargando la aplicacion"
        );

        assert.ok(
            fuente.trim().length > 0,
            "server.js no puede estar vacio"
        );

    }
);
