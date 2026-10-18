/**
 * Validacion de parametros de ruta en las peticiones reales.
 *
 * NATURALEZA DE ESTA PRUEBA
 *
 * Es una prueba de regresion contra un defecto real: un :id no
 * numerico llegaba hasta PostgreSQL, que rechazaba el tipo y
 * devolvia 500 con su mensaje crudo:
 *
 *   {"success":false,"message":"invalid input syntax for type integer: \"abc\""}
 *
 * Eso filtra el motor de base de datos y el tipo de la columna,
 * y convierte una peticion mal formada en un error de servidor.
 * Lo dispara cualquier usuario autenticado escribiendo una letra
 * en un id.
 *
 * Estas pruebas se hacen contra la app montada, no contra
 * double de middlewares, porque lo que importa es que el
 * middleware se EJECUTE de verdad en la cadena de Express.
 *
 * AISLAMIENTO
 *
 * No crea datos. Solo comprueba status y cuerpo.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    verifyTestConnection,
    closeTestPool
} = require("../helpers/database.helper");

const request =
    require("supertest");

const jwt =
    require("jsonwebtoken");

const TEST_DATABASE_NAME =
    "serverhub_test";

/**
 * Cadenas que en algún momento llegaron a la respuesta del
 * servidor. Ninguna debe aparecer ya.
 */
const FUGAS = [
    "invalid input syntax",
    "syntax error",
    "SQLSTATE",
    "pg.",
    "postgres",
    "SQL error"
];

const app =
    require("../../src/app");

const {
    MENSAJE
} = require(
    "../../src/middlewares/" +
    "validate-params.middleware"
);

let token;

/**
 * Todas las rutas con un :id que espera un entero.
 *
 * Se recorren enteras, no solo una muestra: el defecto estaba
 * en todas a la vez, y basta que una quede sin proteger para
 * que el hueco siga abierto.
 */
const RUTAS_CON_ID = [
    ["GET", "/api/server/abc"],
    ["PUT", "/api/server/abc"],
    ["DELETE", "/api/server/abc"],
    ["GET", "/api/server/abc/metrics"],
    ["GET", "/api/server/abc/latest"],
    ["GET", "/api/server/abc/agent"],
    ["POST", "/api/server/abc/verify-password"],
    ["POST", "/api/server/abc/admin-session"],
    ["POST", "/api/server/abc/admin-session/logout"],
    ["POST", "/api/server/abc/admin-session/refresh"],
    ["GET", "/api/server/abc/commands/5"],
    ["GET", "/api/server/abc/processes"],
    ["POST", "/api/server/abc/processes/details"],
    ["POST", "/api/server/abc/processes/kill"],
    ["POST", "/api/server/abc/processes/start"],
    ["POST", "/api/server/abc/processes/classify"],
    ["GET", "/api/server/abc/processes/tree"],
    ["GET", "/api/server/abc/services"],
    ["POST", "/api/server/abc/services/details"],
    ["POST", "/api/server/abc/services/start"],
    ["POST", "/api/server/abc/services/stop"],
    ["POST", "/api/server/abc/services/restart"],
    ["POST", "/api/server/abc/files/browse"],
    ["POST", "/api/server/abc/files/search"],
    ["POST", "/api/server/abc/files/download"],
    ["POST", "/api/server/abc/files/upload"],
    ["POST", "/api/server/abc/files/create-folder"],
    ["POST", "/api/server/abc/files/rename"],
    ["POST", "/api/server/abc/files/delete"],
    ["POST", "/api/server/abc/files/move"],
    ["POST", "/api/server/abc/system/reboot"],
    ["GET", "/api/server/abc/technologies/discovery"],
    ["POST", "/api/transfers/abc/download"],
    ["POST", "/api/transfers/abc/upload"],
    ["GET", "/api/agent/commands/download/abc"]
];

/**
 * Valores que no son un id valido. Todos llegaron a
 * PostgreSQL y todos devolvieron su mensaje crudo.
 */
const IDS_INVALIDOS = [
    "abc",
    "1.5",
    "1e5",
    "0x10",
    "-1",
    "0",
    "%20",
    "1%20",
    "1 OR 1=1",
    "1;DROP TABLE servers",
    "٣",
    "2147483648"
];

function pedir(
    metodo,
    ruta,
    cuerpo
) {

    return request(app)
        [metodo.toLowerCase()](ruta)
        .set(
            "Authorization",
            `Bearer ${token}`
        )
        .set(
            "Content-Type",
            "application/json"
        )
        .send(
            cuerpo ??
            JSON.stringify(
                {
                    password:
                        "x",
                    pid: 1,
                    serviceName:
                        "x",
                    path: "/tmp"
                }
            )
        );

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

    const {
        JWT_SECRET
    } = require(
        "../../src/config/env"
    );

    token =
        jwt.sign(
            {
                id: 999999,
                email:
                    "params@serverhub.test"
            },
            JWT_SECRET,
            {
                expiresIn: "5m"
            }
        );

});

after(async () => {

    await closeTestPool();

});

test(
    "ningun id invalido deja pasar texto de la base de datos",
    async () => {

        const fugas = [];

        for (
            const [metodo, ruta] of
            RUTAS_CON_ID
        ) {

            const id =
                ruta.replace(
                    "abc",
                    "xyz"
                );

            const respuesta =
                await pedir(
                    metodo,
                    id
                );

            const cuerpo =
                JSON.stringify(
                    respuesta.body
                );

            for (
                const fuga of FUGAS
            ) {

                if (
                    cuerpo.includes(fuga)
                ) {

                    fugas.push(
                        `${metodo} ${id} -> ` +
                        `${respuesta.status} ` +
                        cuerpo.slice(0, 90)
                    );

                }

            }

        }

        assert.deepEqual(
            fugas,
            [],
            "estas rutas siguen filtrando " +
            "detalle de la base de datos:\n" +
            fugas.join("\n")
        );

    }
);

test(
    "un id invalido responde 400 con el mensaje previsto",
    async () => {

        for (
            const [metodo, ruta] of
            RUTAS_CON_ID
        ) {

            const respuesta =
                await pedir(
                    metodo,
                    ruta
                );

            assert.equal(
                respuesta.status,
                400,
                `${metodo} ${ruta} deberia ` +
                "responder 400, no " +
                respuesta.status
            );

            assert.equal(
                respuesta.body.success,
                false
            );

            assert.equal(
                respuesta.body.message,
                MENSAJE,
                `${metodo} ${ruta} deberia ` +
                `devolver "${MENSAJE}"`
            );

        }

    }
);

test(
    "rechaza todas las formas de id que no son enteras",
    async () => {

        for (
            const id of IDS_INVALIDOS
        ) {

            const respuesta =
                await pedir(
                    "GET",
                    `/api/server/${id}`
                );

            assert.equal(
                respuesta.status,
                400,
                `/api/server/${id} deberia ` +
                "responder 400, no " +
                respuesta.status
            );

        }

    }
);

test(
    "un id numerico sigue llegando al controlador",
    async () => {

        /**
         * La contraprueba de que el middleware no se ha pasado
         * de celoso. Un 999999 no existe, asi que la respuesta
         * debe ser la de "no encontrado" del servicio, no el 400
         * del validador.
         *
         * Si esto fallara con 400, el middleware estaria
         * rechazando ids validos y dejaria el producto
         * inutilizable.
         */
        const respuesta =
            await pedir(
                "GET",
                "/api/server/999999"
            );

        assert.equal(
            respuesta.status,
            404
        );

        assert.equal(
            respuesta.body.message,
            "Servidor no encontrado"
        );

        /**
         * Y los numeros grandes tambien valen: PostgreSQL
         * usa integer, pero un id fuera de rango debe dar 400,
         * no un 500 con error de tipo.
         */
        for (
            const id of
            [
                "1",
                "42",
                "2147483647"
            ]
        ) {

            const r =
                await pedir(
                    "GET",
                    `/api/server/${id}`
                );

            assert.notEqual(
                r.status,
                500,
                `/api/server/${id} no debe ` +
                "devolver 500"
            );

        }

    }
);

test(
    "un numero fuera del rango de integer da 400, no 500",
    async () => {

        /**
         * El rango de integer de PostgreSQL llega hasta
         * 2147483647. Un numero mayor es un id que no puede
         * existir, pero sigue siendo una peticion mal formada:
         * debe ser 400, no un 500 por tipo.
         */
        for (
            const id of
            [
                "2147483648",
                "99999999999999"
            ]
        ) {

            const respuesta =
                await pedir(
                    "GET",
                    `/api/server/${id}`
                );

            assert.equal(
                respuesta.status,
                400,
                `/api/server/${id} deberia ` +
                "responder 400, no " +
                respuesta.status
            );

            assert.equal(
                respuesta.body.message,
                MENSAJE
            );

        }

    }
);

test(
    "los transferId siguen siendo UUID y no se rechazan",
    async () => {

        /**
         * :transferId es un crypto.randomUUID(). Si el
         * middleware lo tratara como entero, las descargas y
         * subidas de archivos dejarian de funcionar.
         *
         * Se manda un valor con la forma de un UUID y se
         * comprueba que NO responde 400: tiene que pasar a la
         * comprobacion de sesion administrativa, que es lo
         * que corresponde cuando el transferId no existe.
         *
         * GET /download/:transferId responde 401 porque pide
         * sesion administrativa antes de buscar la
         * transferencia. PUT /upload/:transferId no se prueba
         * con GET porque es otra metodo y su ruta responde de
         * forma distinta.
         */
        const uuid =
            "3f2504e0-4f89-41d3-9a0c-" +
            "0305e82c3301";

        const descarga =
            await pedir(
                "GET",
                `/api/transfers/download/${uuid}`
            );

        assert.notEqual(
            descarga.status,
            400,
            "un transferId con forma de UUID " +
            "no debe rechazarse como entero"
        );

        assert.equal(
            descarga.status,
            401,
            "sin sesion administrativa " +
            "debe pedirla (401)"
        );

    }
);

test(
    "las rutas con sufijo aceptan un id numerico valido",
    async () => {

        /**
         * Regresion de un bug real que la validacion de
         * extremo a extremo destapo.
         *
         * El matcher de rutas comparaba por POSICION y se
         * saltaba los segmentos literales del patron. Con eso,
         * "/31766/admin-session" casaba con el patron
         * "/:id/download" y leia "admin-session" como si fuera
         * el id. Como no es un entero, respondia 400 y era
         * IMPOSIBLE abrir una sesion administrativa con el
         * backend entero en pie.
         *
         * Los tests de este archivo no lo detectaron porque
         * todos usaban un id invalido de verdad ("abc"), que
         * falla por el motivo correcto y por el equivocado. Lo
         * que faltaba era un id VALIDO en una ruta de mas de
         * un segmento.
         */
        const id = "31766";

        const rutas = [
            ["POST", `/api/server/${id}/admin-session`],
            ["POST", `/api/server/${id}/admin-session/logout`],
            ["GET",  `/api/server/${id}/metrics`],
            ["GET",  `/api/server/${id}/agent`],
            ["GET",  `/api/server/${id}/latest`],
            ["GET",  `/api/server/${id}/processes`],
            ["GET",  `/api/server/${id}/services`],
            ["GET",  `/api/server/${id}/technologies/discovery`],
            ["POST", `/api/server/${id}/files/browse`]
        ];

        for (
            const [metodo, ruta] of rutas
        ) {

            const respuesta =
                await pedir(metodo, ruta);

            /**
             * Cualquier cosa menos un 400 del VALIDADOR DE ID.
             *
             * logout responde 400 si no llega un token de sesion
             * en el cuerpo, y eso es correcto: no es el id. Por
             * eso la comprobacion mira el mensaje y no solo el
             * status.
             */
            assert.notEqual(
                respuesta.body.message,
                MENSAJE,
                `${ruta} no debe responder el ` +
                "400 del validador de id: el id " +
                "es numerico y valido"
            );

        }

    }
);

test(
    "los segmentos literales de un patron se respetan",
    async () => {

        /**
         * Prueba directa de la funcion, sin pasar por HTTP.
         *
         * "/:id/admin-session" solo extrae un id de
         * "/1/admin-session". De "/1/admin-session/x" no
         * extrae nada, porque la ruta es mas larga, y de
         * "/1/download" tampoco, porque el literal no coincide.
         */
        const {
            extraerParams
        } = require(
            "../../src/middlewares/" +
            "validate-params.middleware"
        );

        assert.deepEqual(
            extraerParams(
                "/1/admin-session",
                "/:id/admin-session"
            ),
            { id: "1" }
        );

        assert.deepEqual(
            extraerParams(
                "/1/download",
                "/:id/admin-session"
            ),
            {},
            "un literal distinto significa " +
            "que no es esa ruta"
        );

        assert.deepEqual(
            extraerParams(
                "/1/admin-session/x",
                "/:id/admin-session"
            ),
            {},
            "una URL mas larga que el " +
            "patron no es esa ruta"
        );

        assert.deepEqual(
            extraerParams(
                "/1/commands/5",
                "/:id/commands/:commandId"
            ),
            { id: "1", commandId: "5" }
        );

        assert.deepEqual(
            extraerParams(
                "/health",
                "/:id"
            ),
            { id: "health" },
            "extraerParams no sabe si " +
            "'health' es un id valido: eso lo " +
            "decide el validador, que lo " +
            "rechaza por no ser entero"
        );

    }
);

test(
    "las rutas sin id siguen funcionando",
    async () => {

        /**
         * El middleware se monta a nivel de router, asi que
         * toca tambien las rutas sin :id. Si bloqueara el
         * paso, el health check y el listado de servidores
         * desaparecerian.
         */
        const health =
            await request(app)
                .get("/api/health");

        assert.equal(
            health.status,
            200
        );

        const listar =
            await request(app)
                .get("/api/server")
                .set(
                    "Authorization",
                    `Bearer ${token}`
                );

        assert.equal(
            listar.status,
            200
        );

    }
);
