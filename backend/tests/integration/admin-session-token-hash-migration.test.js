/**
 * MIGRACION DE token EN CLARO A token_hash.
 *
 * Se prueba en un esquema temporal aislado dentro de
 * serverhub_test, nunca sobre la tabla real. La migracion se
 * ejecuta leida del archivo .sql y pasada a PostgreSQL, no
 * reimplementada en JavaScript: asi lo que se verifica es el
 * archivo, no una copia.
 *
 * users y servers se crean en public porque las claves
 * ajenas de admin_sessions los necesitan, y se borran en el
 * finally. La tabla admin_sessions vive en el esquema
 * temporal.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const {
    verifyTestConnection,
    closeTestPool
} = require("../helpers/database.helper");

const {
    Client
} = require("pg");

const TEST_DATABASE_NAME =
    "serverhub_test";

const RUTA_MIGRACION =
    path.resolve(
        __dirname,
        "..",
        "..",
        "migrations",
        "20260928_admin_session_token_hash.sql"
    );

/**
 * DDL identico al que existia antes de la migracion, con
 * token en claro. Las FK se declaran sin REFERENCES para que
 * el esquema temporal sea autonomo.
 */
const DDL_PREVIO = `
    CREATE TABLE admin_sessions (
        id serial PRIMARY KEY,
        server_id integer NOT NULL,
        user_id integer NOT NULL,
        token text NOT NULL,
        expires_at timestamp NOT NULL,
        created_at timestamp
            DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT admin_sessions_token_key
            UNIQUE (token),
        CONSTRAINT admin_sessions_user_server_key
            UNIQUE (user_id, server_id)
    )
`;

let esquema = null;
let cliente = null;

async function nuevoCliente() {
    const u = new URL(
        process.env.DATABASE_URL_TEST.trim()
    );

    return new Client({
        host: decodeURIComponent(u.hostname),
        port: u.port === "" ? "5432" : u.port,
        database: decodeURIComponent(
            u.pathname.replace(/^\//, "")
        ),
        user: decodeURIComponent(u.username),
        password: decodeURIComponent(u.password),
        application_name: "f910b-migration"
    });
}

/**
 * search_path con el esquema temporal delante de public,
 * que es lo que hace que las tablas sin calificar
 * resuelvan ahi.
 */
async function apuntarAEsquema(c) {
    await c.query(
        "SET search_path TO " +
            esquema + ", public"
    );
}

async function aplicarMigracion(c) {
    const sql = fs.readFileSync(
        RUTA_MIGRACION, "utf8"
    );
    try {
        await c.query(sql);
        return null;
    } catch (e) {
        return e;
    }
}

async function columnasDe(c) {
    const r = await c.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = $1
           AND table_name = 'admin_sessions'`,
        [esquema]
    );
    return r.rows.map(x => x.column_name);
}

async function restriccionesDe(c) {
    const r = await c.query(
        `SELECT c.conname,
                pg_get_constraintdef(
                    c.oid, true
                ) AS def
         FROM pg_constraint c
         JOIN pg_namespace n
            ON n.oid = c.connamespace
         JOIN pg_class t
            ON t.oid = c.conrelid
         WHERE n.nspname = $1
           AND t.relname = 'admin_sessions'`,
        [esquema]
    );
    return new Map(
        r.rows.map(x => [x.conname, x.def])
    );
}

/**
 * Estado inicial limpio del esquema temporal.
 */
async function preparar(c) {
    await c.query(
        "DROP SCHEMA IF EXISTS " +
            esquema + " CASCADE"
    );
    await c.query(
        "CREATE SCHEMA " + esquema
    );
    await apuntarAEsquema(c);
    await c.query(DDL_PREVIO);
}

before(async () => {
    const info = await verifyTestConnection();
    assert.equal(
        info.database, TEST_DATABASE_NAME
    );

    esquema =
        "f910b_" +
        crypto.randomBytes(5)
            .toString("hex");

    cliente = await nuevoCliente();
    await cliente.connect();
    await apuntarAEsquema(cliente);
    await preparar(cliente);
});

after(async () => {

    if (cliente !== null) {

        await cliente.query(
            "DROP SCHEMA IF EXISTS " +
                esquema + " CASCADE"
        );
        await cliente.end();
        cliente = null;

    }

    await closeTestPool();

});

/**
 * CASO 1.
 */
test(
    "la tabla previa tiene la columna token y su restricción",
    async () => {

        const cols =
            await columnasDe(cliente);

        assert.ok(
            cols.includes("token"),
            "token debe existir antes"
        );
        assert.ok(
            !cols.includes("token_hash")
        );

        const cons =
            await restriccionesDe(cliente);

        assert.equal(
            cons.get("admin_sessions_token_key"),
            "UNIQUE (token)"
        );
        assert.equal(
            cons.get(
                "admin_sessions_user_server_key"
            ),
            "UNIQUE (user_id, server_id)"
        );

    }
);

/**
 * CASO 2: la guarda aborta con filas, sin filtrar nada.
 */
test(
    "la guarda aborta si hay alguna fila y no toca el esquema",
    async () => {

        await preparar(cliente);

        await cliente.query(
            `INSERT INTO admin_sessions
                (server_id, user_id, token,
                 expires_at)
             VALUES
                (1, 1, repeat('a', 64),
                 CURRENT_TIMESTAMP
                    + INTERVAL '1 hour')`
        );

        const e =
            await aplicarMigracion(cliente);

        assert.ok(
            e,
            "debe abortar"
        );
        assert.equal(
            e.code, "23514",
            "check_violation"
        );
        assert.ok(
            e.message.includes(
                "admin_sessions no esta vacia"
            ),
            "mensaje fijo, sin tokens: " +
            e.message
        );
        assert.ok(
            !e.message.includes(
                "a".repeat(64)
            )
        );

        // La transaccion del DO quedo abortada, asi que
        // se revierte explicitamente antes de seguir.
        await cliente.query("ROLLBACK");

        const cols =
            await columnasDe(cliente);

        assert.ok(
            cols.includes("token"),
            "token sigue presente"
        );
        assert.ok(
            !cols.includes("token_hash"),
            "la migracion no toco nada"
        );

        const cons =
            await restriccionesDe(cliente);
        assert.equal(
            cons.get(
                "admin_sessions_token_key"
            ),
            "UNIQUE (token)"
        );

        await cliente.query(
            "DELETE FROM admin_sessions"
        );

    }
);

/**
 * CASOS 3 a 8.
 */
test(
    "con la tabla vacía la migración aplica y deja el esquema correcto",
    async () => {

        await preparar(cliente);

        const e =
            await aplicarMigracion(cliente);

        assert.equal(
            e, null,
            "no debe fallar: " +
            (e ? e.message : "")
        );

        const cols =
            await columnasDe(cliente);

        // 4. token desaparece
        assert.ok(
            !cols.includes("token"),
            "token debe desaparecer"
        );

        // 5. token_hash aparece
        assert.ok(
            cols.includes("token_hash")
        );

        const tipo =
            await cliente.query(
                `SELECT data_type,
                        character_maximum_length
                            AS len,
                        is_nullable,
                        column_default
                 FROM information_schema.columns
                 WHERE table_schema = $1
                   AND table_name =
                        'admin_sessions'
                   AND column_name =
                        'token_hash'`,
                [esquema]
            );

        assert.equal(
            tipo.rows[0].data_type,
            "character"
        );
        assert.equal(
            tipo.rows[0].len, 64
        );

        // 6. NOT NULL y sin default
        assert.equal(
            tipo.rows[0].is_nullable, "NO"
        );
        assert.equal(
            tipo.rows[0].column_default,
            null
        );

        const cons =
            await restriccionesDe(cliente);

        // 7. UNIQUE(token_hash)
        assert.equal(
            cons.get(
                "admin_sessions_token_hash_key"
            ),
            "UNIQUE (token_hash)"
        );

        // 8. UNIQUE(user_id, server_id) permanece
        assert.equal(
            cons.get(
                "admin_sessions_user_server_key"
            ),
            "UNIQUE (user_id, server_id)"
        );

        // y la antigua ya no esta
        assert.equal(
            cons.get(
                "admin_sessions_token_key"
            ),
            undefined
        );

    }
);

/**
 * CASO 9: la segunda ejecucion falla.
 */
test(
    "una segunda ejecución falla claramente",
    async () => {

        const e =
            await aplicarMigracion(cliente);

        assert.ok(
            e,
            "la segunda ejecucion debe fallar"
        );
        assert.ok(
            e.message.includes("token"),
            "debe mencionar la columna: " +
            e.message
        );

        await cliente.query("ROLLBACK");

    }
);

/**
 * El esquema temporal es descartable y se limpia.
 */
test(
    "el esquema temporal se puede descartar",
    async () => {

        const r = await cliente.query(
            `SELECT count(*)::int AS n
             FROM information_schema.schemata
             WHERE schema_name = $1`,
            [esquema]
        );

        assert.equal(
            r.rows[0].n, 1
        );

        // DROP sobre un esquema que existe no falla
        const otros = new Client({
            host: decodeURIComponent(
                new URL(
                    process.env
                        .DATABASE_URL_TEST
                ).hostname
            ),
            port: 5432,
            database: TEST_DATABASE_NAME,
            user: decodeURIComponent(
                new URL(
                    process.env
                        .DATABASE_URL_TEST
                ).username
            ),
            password: decodeURIComponent(
                new URL(
                    process.env
                        .DATABASE_URL_TEST
                ).password
            )
        });

        await otros.connect();
        await otros.query(
            "DROP SCHEMA IF EXISTS " +
                esquema + " CASCADE"
        );
        await otros.end();

        // Tras dropear el esquema, el search_path de este
        // cliente apunta a un esquema inexistente. Sin
        // restaurarlo, el DROP final del after falla.
        await apuntarAEsquema(cliente);
        await cliente.query(
            "CREATE SCHEMA " + esquema
        );
        await apuntarAEsquema(cliente);
        await cliente.query(DDL_PREVIO);
    }
);
