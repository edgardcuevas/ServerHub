const { Pool } = require("pg");

const {
    DB_HOST,
    DB_PORT,
    DB_NAME,
    DB_USER,
    DB_PASSWORD,
    DB_POOL_MAX,
    DB_POOL_IDLE_TIMEOUT_MS,
    DB_POOL_CONNECTION_TIMEOUT_MS
} = require("./env");

const pool = new Pool({
    host: DB_HOST,
    port: DB_PORT,
    database: DB_NAME,
    user: DB_USER,
    password: DB_PASSWORD,
    max: DB_POOL_MAX,
    idleTimeoutMillis:
        DB_POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis:
        DB_POOL_CONNECTION_TIMEOUT_MS
});

module.exports = pool;