/**
 * PRUEBA DE LA MIGRACION DE refresh_tokens.
 *
 * Se aplica sobre un ESQUEMA TEMPORAL con su propia tabla
 * users, para no depender del orden de otras pruebas ni
 * tocar la tabla real. La migracion usa nombres sin
 * calificar y la FK `REFERENCES users`, asi que search_path
 * la dirige al esquema aislado sin reescribir el SQL.
 *
 * Se aplica DOS VECES en el mismo esquema: la segunda
 * ejecucion es la prueba de idempotencia.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("fs");

const path =
    require("path");

const {
    verifyTestConnection,
    getTestPool
} = require("../helpers/database.helper");

const MIGRATION_PATH =
    path.resolve(
        __dirname,
        "..",
        "..",
        "migrations",
        "20261019_refresh_tokens.sql"
    );

const MIGRATION_SQL =
    fs.readFileSync(
        MIGRATION_PATH,
        "utf8"
    );

const ESQUEMA =
    "refresh_tokens_migration_test";

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    const pool =
        getTestPool();

    const client =
        await pool.connect();

    try {

        await client.query(
            "DROP SCHEMA IF EXISTS " +
            ESQUEMA + " CASCADE"
        );

        await client.query(
            "CREATE SCHEMA " + ESQUEMA
        );

        await client.query(
            "SET search_path TO " + ESQUEMA
        );

        await client.query(
            "CREATE TABLE users (id SERIAL PRIMARY KEY)"
        );

        await client.query(
            MIGRATION_SQL
        );

        await client.query(
            MIGRATION_SQL
        );

    } finally {

        await client.query(
            "SET search_path TO public"
        );

        client.release();

    }

});

after(async () => {

    const pool =
        getTestPool();

    await pool.query(
        "DROP SCHEMA IF EXISTS " +
        ESQUEMA + " CASCADE"
    );

});

function queryEnEsquema(sql, params = []) {

    const pool =
        getTestPool();

    return pool.query(
        sql,
        params
    );

}

test(
    "la migracion es idempotente y crea la tabla",
    async () => {

        const result =
            await queryEnEsquema(
                `SELECT table_name
                 FROM information_schema.tables
                 WHERE table_schema = $1
                 AND table_name = $2`,
                [ESQUEMA, "refresh_tokens"]
            );

        assert.equal(
            result.rows.length,
            1
        );

    }
);

test(
    "las columnas tienen el tipo y la nulabilidad esperados",
    async () => {

        const result =
            await queryEnEsquema(
                `SELECT column_name, data_type,
                        is_nullable, column_default
                 FROM information_schema.columns
                 WHERE table_schema = $1
                 AND table_name = 'refresh_tokens'
                 ORDER BY ordinal_position`,
                [ESQUEMA]
            );

        const columnas =
            Object.fromEntries(
                result.rows.map(
                    fila => [
                        fila.column_name,
                        fila
                    ]
                )
            );

        assert.deepEqual(
            Object.keys(columnas),
            [
                "id",
                "user_id",
                "token_hash",
                "family_id",
                "expires_at",
                "revoked_at",
                "created_at",
                "replaced_by"
            ]
        );

        assert.equal(
            columnas.user_id.is_nullable,
            "NO"
        );

        assert.equal(
            columnas.token_hash.data_type,
            "character"
        );

        assert.equal(
            columnas.family_id.data_type,
            "uuid"
        );

        assert.equal(
            columnas.revoked_at.is_nullable,
            "YES"
        );

        assert.equal(
            columnas.created_at.is_nullable,
            "NO"
        );

        assert.match(
            columnas.created_at.column_default,
            /CURRENT_TIMESTAMP/i
        );

    }
);

test(
    "token_hash es unico y las claves foraneas se comportan como se espera",
    async () => {

        const pool =
            getTestPool();

        const result =
            await pool.query(
                `SELECT conname,
                        contype,
                        pg_get_constraintdef(oid) AS def
                 FROM pg_constraint
                 WHERE conrelid = $1::regclass`,
                [ESQUEMA + ".refresh_tokens"]
            );

        const defs =
            result.rows.map(
                fila => fila.def
            );

        assert.ok(
            defs.some(
                def =>
                    def ===
                    "UNIQUE (token_hash)"
            ),
            "falta UNIQUE (token_hash)"
        );

        assert.ok(
            defs.some(
                def =>
                    /REFERENCES\s+\S*users\(id\)/.test(
                        def
                    ) &&
                    def.includes(
                        "ON DELETE CASCADE"
                    )
            ),
            "falta la FK a users con CASCADE"
        );

        assert.ok(
            defs.some(
                def =>
                    /REFERENCES\s+\S*refresh_tokens\(id\)/.test(
                        def
                    ) &&
                    def.includes(
                        "ON DELETE SET NULL"
                    )
            ),
            "falta la FK replaced_by"
        );

    }
);

test(
    "existen los indices de familia, usuario y caducidad",
    async () => {

        const pool =
            getTestPool();

        const result =
            await pool.query(
                `SELECT indexname
                 FROM pg_indexes
                 WHERE schemaname = $1
                 AND tablename = 'refresh_tokens'`,
                [ESQUEMA]
            );

        const nombres =
            new Set(
                result.rows.map(
                    fila => fila.indexname
                )
            );

        for (const indice of [
            "idx_refresh_tokens_family_id",
            "idx_refresh_tokens_user_id",
            "idx_refresh_tokens_expires_at"
        ]) {

            assert.ok(
                nombres.has(indice),
                "falta " + indice
            );

        }

    }
);
