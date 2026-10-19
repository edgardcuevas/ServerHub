/**
 * Pruebas del pool de PostgreSQL.
 *
 * Antes se construia con los valores por defecto de pg: 10
 * clientes y sin timeout de conexion. Ahora se leen del
 * entorno con un respaldo que siempre es valido.
 */

const {
    test,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

process.env.DOTENV_CONFIG_QUIET = "true";

process.env.ADMIN_SESSION_TOKEN_PEPPER =
    "9f86d081884c7d659a2feaa0c55ad015" +
    "a3bf4f1b2b0b822cd15d6c15b0f00a08";

function cargarPool() {

    delete require.cache[
        require.resolve(
            "../../../src/config/db"
        )
    ];

    delete require.cache[
        require.resolve(
            "../../../src/config/env"
        )
    ];

    return require(
        "../../../src/config/db"
    );

}

const pools = [];

after(async () => {

    await Promise.all(
        pools.map(
            pool => pool.end()
        )
    );

});

test(
    "el pool usa los valores del entorno",
    async () => {

        process.env.DB_POOL_MAX = "17";
        process.env.DB_POOL_IDLE_TIMEOUT_MS =
            "12345";
        process.env.DB_POOL_CONNECTION_TIMEOUT_MS =
            "2345";

        const pool = cargarPool();

        pools.push(pool);

        assert.equal(
            pool.options.max,
            17
        );

        assert.equal(
            pool.options.idleTimeoutMillis,
            12345
        );

        assert.equal(
            pool.options.connectionTimeoutMillis,
            2345
        );

    }
);

test(
    "sin configurar cae en los valores por defecto",
    async () => {

        delete process.env.DB_POOL_MAX;
        delete process.env
            .DB_POOL_IDLE_TIMEOUT_MS;
        delete process.env
            .DB_POOL_CONNECTION_TIMEOUT_MS;

        const pool = cargarPool();

        pools.push(pool);

        assert.equal(
            pool.options.max,
            10
        );

        assert.equal(
            pool.options.idleTimeoutMillis,
            10000
        );

        assert.equal(
            pool.options.connectionTimeoutMillis,
            5000
        );

    }
);

test(
    "un valor invalido no reduce el pool a cero",
    async () => {

        process.env.DB_POOL_MAX = "abc";

        const pool = cargarPool();

        pools.push(pool);

        assert.equal(
            pool.options.max,
            10
        );

        delete process.env.DB_POOL_MAX;

    }
);
