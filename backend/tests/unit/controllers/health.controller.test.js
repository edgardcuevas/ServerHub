/**
 * Pruebas unitarias del health check. No abren conexion:
 * sustituyen config/db en require.cache antes de cargar el
 * controlador.
 */

const {
    test,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const path = require("path");
const Module = require("module");

const RUTA_DB =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "config",
        "db.js"
    );

const RUTA_CONTROLLER =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "controllers",
        "health.controller.js"
    );

function cargarConPool(
    pool
) {

    require.cache[RUTA_DB] = {
        exports: pool,
        id: RUTA_DB,
        filename: RUTA_DB,
        loaded: true,
        children: [],
        paths: Module._nodeModulePaths(
            path.dirname(RUTA_DB)
        )
    };

    delete require.cache[RUTA_CONTROLLER];

    const modulo = new Module(
        "health.controller.aislado",
        null
    );

    modulo.filename = RUTA_CONTROLLER;

    modulo.paths = Module._nodeModulePaths(
        path.dirname(RUTA_CONTROLLER)
    );

    modulo.require = (p) =>
        Module._load(p, modulo, false);

    modulo._compile(
        require("fs").readFileSync(
            RUTA_CONTROLLER,
            "utf8"
        ),
        RUTA_CONTROLLER
    );

    return modulo.exports;

}

function respuestaFalsa() {

    return {
        statusCode: 200,
        body: null,

        status(code) {

            this.statusCode = code;
            return this;

        },

        json(body) {

            this.body = body;
            return this;

        }

    };

}

after(() => {

    delete require.cache[RUTA_DB];
    delete require.cache[RUTA_CONTROLLER];

});

test(
    "con la base viva responde 200 y el estado del pool",
    async () => {

        let consulta = null;

        const { getHealth } =
            cargarConPool({
                query: async (sql) => {

                    consulta = sql;

                },
                totalCount: 3,
                idleCount: 2,
                waitingCount: 1
            });

        const res =
            respuestaFalsa();

        await getHealth({}, res);

        assert.equal(
            consulta,
            "SELECT 1"
        );

        assert.equal(
            res.statusCode,
            200
        );

        assert.equal(
            res.body.status,
            "ok"
        );

        assert.equal(
            res.body.database,
            "connected"
        );

        assert.deepEqual(
            res.body.pool,
            {
                total: 3,
                idle: 2,
                waiting: 1
            }
        );

    }
);

test(
    "con la base caida responde 503",
    async () => {

        const { getHealth } =
            cargarConPool({
                query: async () => {

                    throw new Error(
                        "conexion rechazada"
                    );

                },
                totalCount: 0,
                idleCount: 0,
                waitingCount: 0
            });

        const res =
            respuestaFalsa();

        await getHealth({}, res);

        assert.equal(
            res.statusCode,
            503
        );

        assert.equal(
            res.body.status,
            "error"
        );

        assert.equal(
            res.body.database,
            "disconnected"
        );

        assert.deepEqual(
            res.body.pool,
            {
                total: 0,
                idle: 0,
                waiting: 0
            }
        );

    }
);
