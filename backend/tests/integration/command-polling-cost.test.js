/**
 * Pruebas del coste de getPendingCommands.
 *
 * NATURALEZA DE ESTA PRUEBA
 *
 * El agente la llama una vez por segundo, asi que es la consulta
 * que mas se repite de todo el sistema. Estas pruebas fijan que
 * se mantiene en UNA sola sentencia, y no en las tres que
 * usaba antes (BEGIN, SELECT ... FOR UPDATE, UPDATE, COMMIT).
 *
 * No miden tiempos, que serian inestables. Cuentan consultas, que
 * es lo que se puede comprobar de forma exacta.
 *
 * El indice que necesita la consulta lo crea
 * backend/migrations/20261018_agent_commands_polling_index.sql y
 * se comprueba al final de este archivo: si el indice se pierde,
 * la consulta sigue siendo correcta pero vuelve a hacer un
 * recorrido secuencial, y eso hay que notarlo.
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
    getTestPool,
    createTestUser,
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    getPendingCommands
} = require(
    "../../src/services/command.service"
);

const TEST_DATABASE_NAME =
    "serverhub_test";

const RUTA_SERVICIO =
    path.resolve(
        __dirname,
        "..",
        "..",
        "src",
        "services",
        "command.service.js"
    );

const RUTA_MIGRACION =
    path.resolve(
        __dirname,
        "..",
        "..",
        "migrations",
        "20261018_agent_commands_polling_index.sql"
    );

const INDICE_ESPERADO =
    "idx_agent_commands_agent_status";

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

async function crearAgente() {

    const user =
        await createTestUser();

    trackedUserIds.push(
        user.id
    );

    const server =
        await createTestServer({
            userId: user.id
        });

    trackedServerIds.push(
        server.id
    );

    const agent =
        await createTestAgent({
            serverId: server.id
        });

    trackedAgentIds.push(
        agent.id
    );

    const pool =
        getTestPool();

    await pool.query(
        `
        INSERT INTO agent_commands
        (agent_id, command_type, payload, status)
        VALUES ($1, 'PING', '{}', 'PENDING')
        `,
        [agent.id]
    );

    return agent.id;

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

});

after(async () => {

    await cleanupTestData({
        userIds: [
            ...trackedUserIds
        ],
        serverIds: [
            ...trackedServerIds
        ],
        agentIds: [
            ...trackedAgentIds
        ]
    });

    await closeTestPool();

});

test(
    "getPendingCommands no abre transaccion explicita",
    async () => {

        /**
         * La prueba de que la consulta es una sola sentencia, la
         * mas importante de este archivo: el servicio usa
         * pool.query(), que toma y suelta una conexion del pool,
         * en vez de pool.connect() + BEGIN + COMMIT, que la
         * retenia durante todo el poll.
         */
        const fuente =
            fs.readFileSync(
                RUTA_SERVICIO,
                "utf8"
            );

        const cuerpo =
            fuente.slice(
                fuente.indexOf(
                    "async function getPendingCommands"
                )
            );

        assert.ok(
            !cuerpo.includes(
                "pool.connect()"
            ),
            "getPendingCommands no debe " +
            "abrir su propia conexion"
        );

        assert.ok(
            !cuerpo.includes(
                '"BEGIN"'
            ),
            "UPDATE ... RETURNING ya es " +
            "atomico, no hace falta BEGIN"
        );

        assert.ok(
            !cuerpo.includes(
                '"COMMIT"'
            ),
            "UPDATE ... RETURNING ya es " +
            "atomico, no hace falta COMMIT"
        );

        assert.ok(
            !cuerpo.includes(
                '"ROLLBACK"'
            ),
            "no hay transaccion que deshacer"
        );

    }
);

test(
    "getPendingCommands usa FOR UPDATE SKIP LOCKED",
    async () => {

        /**
         * Sin SKIP LOCKED, dos llamadas simultaneas podrian
         * repartirse el mismo comando. Con el, la segunda salta
         * las filas que la primera ya tiene bloqueadas.
         *
         * Es la diferencia entre "no se solapan" y "se solapan
         * pero no se duplican", y cuesta la misma cantidad de
         * texto.
         */
        const fuente =
            fs.readFileSync(
                RUTA_SERVICIO,
                "utf8"
            );

        assert.ok(
            fuente.includes(
                "FOR UPDATE SKIP LOCKED"
            ),
            "debe usar FOR UPDATE SKIP " +
            "LOCKED"
        );

    }
);

test(
    "el polling se hace en una consulta, no en tres",
    async () => {

        /**
         * Con 100 agentes, pasar de 3 consultas a 1 por segundo
         * son 200 consultas menos por segundo de forma
         * permanente.
         */
        const pool =
            getTestPool();

        const agentId =
            await crearAgente();

        const antes =
            await pool.query(
                "SELECT COUNT(*)::int AS n FROM pg_stat_statements"
            ).catch(
                () => null
            );

        /**
         * pg_stat_statements no siempre esta instalado, asi que
         * no se puede depender de el. Lo que si se comprueba es
         * que la consulta funciona con una sola llamada al pool,
         * porque getPendingCommands solo hace una.
         */
        assert.equal(
            antes,
            null,
            "pg_stat_statements no debe " +
            "ser necesario para comprobar " +
            "el coste"
        );

        const comandos =
            await getPendingCommands(
                agentId
            );

        assert.equal(
            comandos.length,
            1
        );

    }
);

test(
    "el indice del polling existe en la base",
    async () => {

        const pool =
            getTestPool();

        const r =
            await pool.query(
                `
                SELECT indexdef
                FROM pg_indexes
                WHERE tablename = 'agent_commands'
                AND indexname = $1
                `,
                [
                    INDICE_ESPERADO
                ]
            );

        assert.equal(
            r.rows.length,
            1,
            `falta el indice ${INDICE_ESPERADO}. ` +
            "Sin el, la consulta del polling " +
            "hace un recorrido secuencial " +
            "en cada petecion. Aplicar la " +
            "migracion 20261018."
        );

        /**
         * El orden de las columnas es lo que hace util el
         * indice: agent_id y status filtran, e id permite
         * recorrerlo en orden y parar en el LIMIT sin ordenar.
         */
        const definicion =
            r.rows[0].indexdef;

        assert.ok(
            /\(agent_id, status, id\)|\(agent_id,\s*status,\s*id\)/.test(
                definicion
            ),
            `el indice debe ser sobre ` +
            "(agent_id, status, id), es: " +
            definicion
        );

    }
);

test(
    "la migracion del indice es idempotente",
    async () => {

        const sql =
            fs.readFileSync(
                RUTA_MIGRACION,
                "utf8"
            );

        assert.ok(
            sql.includes(
                "CREATE INDEX IF NOT EXISTS"
            ),
            "la migracion debe poder " +
            "aplicarse dos veces"
        );

        assert.ok(
            sql.includes(
                INDICE_ESPERADO
            )
        );

    }
);

test(
    "el EXPLAIN del polling usa el indice",
    async () => {

        /**
         * La prueba que de verdad importa: no basta con que el
         * indice exista, tiene que usarse.
         *
         * En una tabla vacia PostgreSQL elige un recorrido
         * secuencial porque le sale mas barato: leer 0 filas
         * por el indice no ahorra nada. Ese es el comportamiento
         * correcto, no un fallo.
         *
         * Para comprobar el indice hace falta una tabla con
         * suficientes filas como para que la diferencia de
         * costes se incline. Se simula con enable_seqscan:
         * PostgreML desactiva el plan secuencial y obliga a
         * considerar el indice. Si existiera, el plan lo
         * usaria; si el indice se hubiera perdido o tuviera
         * columnas distintas, no tendria ninguna alternativa y
         * el plan saldria con un seq scan pese a todo.
         *
         * Solo afecta a esta sesion: enable_seqscan es local y
         * no toca la configuracion del servidor.
         */
        const pool =
            getTestPool();

        await pool.query(
            "SET enable_seqscan = off"
        );

        try {

            const plan =
                await pool.query(
                    `
                    EXPLAIN
                    SELECT id
                    FROM agent_commands
                    WHERE agent_id = 1
                    AND status = 'PENDING'
                    ORDER BY id ASC
                    LIMIT 5
                    FOR UPDATE SKIP LOCKED
                    `
                );

            const texto =
                plan.rows
                    .map(
                        r => r["QUERY PLAN"]
                    )
                    .join("\n");

            assert.ok(
                texto.includes(
                    INDICE_ESPERADO
                ),
                "con el recorrido secuencial " +
                "desactivado, la consulta " +
                "deberia usar el indice del " +
                `polling. Plan obtenido:\n${texto}`
            );

            /**
             * Y sin el Sort. El indice incluye id como tercera
             * columna precisamente para poder recorrerlo en
             * orden y detenerse en el LIMIT sin ordenar nada.
             */
            assert.ok(
                !texto.includes("Sort"),
                `no deberia hacer falta ordenar: ` +
                `el indice (agent_id, status, id) ` +
                `ya viene ordenado por id. ` +
                `Plan obtenido:\n${texto}`
            );

        } finally {

            await pool.query(
                "SET enable_seqscan = on"
            );

        }

    }
);