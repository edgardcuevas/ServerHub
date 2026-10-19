/**
 * Aplica las migraciones de rendimiento a la base de pruebas y
 * comprueba que los planes de consulta cambian de verdad.
 *
 * POR QUE POBLAR Y DESHACER
 *
 * No basta con que el indice exista. Con tablas de 9 filas,
 * PostgreSQL elige el recorrido secuencial porque le sale mas
 * barato, y el indice no apareceria en el plan aunque estuviera
 * mal definido.
 *
 * Para comprobarlo se insertan miles de filas dentro de una
 * transaccion que despues se deshace con ROLLBACK. El plan se
 * calcula con volumen real de trabajo y la base de pruebas
 * queda igual.
 */

const fs = require("node:fs");
const path = require("node:path");

const {
    verifyTestConnection,
    getTestPool,
    closeTestPool
} = require("../tests/helpers/database.helper");

const MIGRACIONES = [
    "20261018_agent_commands_polling_index.sql",
    "20261018_performance_indexes.sql"
];

const FILAS_METRICAS = 120000;
const FILAS_ALERTAS = 20000;
const FILAS_USUARIOS = 50;
const SERVIDORES_POR_USUARIO = 8;
const FILAS_COMANDOS_POR_AGENTE = 12;

const CONSULTAS = [
    {
        nombre: "ultima metrica de un agente",
        indice: "idx_server_metrics_agent_created",
        sql: `
            SELECT cpu_usage, created_at
            FROM server_metrics
            WHERE agent_id = $AGENTE
            ORDER BY created_at DESC
            LIMIT 1
        `
    },
    {
        nombre: "ultimas 100 metricas de un agente",
        indice: "idx_server_metrics_agent_created",
        sql: `
            SELECT cpu_usage, created_at
            FROM server_metrics
            WHERE agent_id = $AGENTE
            ORDER BY created_at DESC
            LIMIT 100
        `
    },
    {
        nombre: "alerta abierta de un servidor y tipo",
        indice: "idx_alerts_server_type_resolved",
        sql: `
            SELECT id FROM alerts
            WHERE server_id = $SERVIDOR
            AND type = 'CPU_HIGH'
            AND is_resolved = false
        `
    },
    {
        nombre: "servidores de un usuario",
        indice: "idx_servers_user_id",
        sql: `
            SELECT id FROM servers
            WHERE user_id = $USUARIO
        `
    },
    {
        nombre: "servidor de un usuario (ownership)",
        /**
         * Aqui el indice correcto NO es el de user_id.
         *
         * La consulta filtra por id (clave primaria) y user_id.
         * PostgreSQL busca por servers_pkey, que es mas
         * selectivo que user_id: la clave primaria identifica
         * una fila exacta, mientras que user_id devuelve las
         * de todos los servidores de esa persona.
         *
         * Se listan los dos como aceptables porque lo que se
         * comprueba es que la consulta no se vaya a un recorrido
         * secuencial de la tabla, que es lo quecostaria a escala.
         */
        indices: [
            "servers_pkey",
            "idx_servers_user_id"
        ],
        sql: `
            SELECT id FROM servers
            WHERE id = $SERVIDOR
            AND user_id = $USUARIO
        `
    },
    {
        nombre: "polling de comandos del agente",
        indice: "idx_agent_commands_agent_status",
        sql: `
            SELECT id FROM agent_commands
            WHERE agent_id = $AGENTE
            AND status = 'PENDING'
            ORDER BY id ASC
            LIMIT 5
            FOR UPDATE SKIP LOCKED
        `
    }
];

function linea(c = "-", n = 76) {
    return c.repeat(n);
}

function planUsaIndice(
    plan,
    indices
) {

    const lista = Array.isArray(indices)
        ? indices
        : [indices];

    return lista.some(
        indice =>
            new RegExp(
                `\\"?(?:\\w+\\.)?${indice}\\"?`,
                "s"
            ).test(plan)
    );

}

async function aplicarMigraciones() {

    const pool = getTestPool();

    for (
        const nombre of MIGRACIONES
    ) {

        const sql =
            fs.readFileSync(
                path.resolve(
                    __dirname,
                    "..",
                    "migrations",
                    nombre
                ),
                "utf8"
            );

        await pool.query(sql);

    }

}

async function main() {

    const info =
        await verifyTestConnection();

    console.log(
        `\nIndices de rendimiento  (${info.database})`
    );
    console.log(linea("="));

    console.log("\n[1] Aplicar migraciones");

    await aplicarMigraciones();

    console.log(
        "    aplicadas " +
        MIGRACIONES.length +
        " migraciones"
    );

    await aplicarMigraciones();

    console.log(
        "    reaplicadas sin error " +
        "(idempotentes)"
    );

    console.log(`\n${linea()}`);
    console.log(
        "[2] Poblar con volumen " +
        "(se deshace al final)"
    );

    const pool = getTestPool();
    const client = await pool.connect();

    await client.query("BEGIN");

    try {

        const u =
            await client.query(
                `
                SELECT id FROM users
                ORDER BY id LIMIT 1
                `
            );

        if (u.rows.length === 0) {
            throw new Error(
                "no hay usuarios en la base " +
                "de pruebas"
            );
        }

        const usuario = u.rows[0].id;

        /**
         * Los datos se reparten como en un sistema real:
         * muchos usuarios con pocos servidores cada uno, y
         * comandos repartidos entre todos los agentes.
         *
         * Poner 400 servidores de un solo usuario y 2000
         * comandos de un solo agente haria que el recorrido
         * secuencial acertara siempre, y el test daria un falso
         * "no hace falta indice" sobre datos que no existen.
         */
        const usuarios =
            await client.query(
                `
                INSERT INTO users
                (name, email, password_hash)
                SELECT 'volumen-' || g,
                       'volumen-' || g ||
                       '@serverhub.test',
                       'x'
                FROM generate_series(1, $1) g
                RETURNING id
                `,
                [FILAS_USUARIOS]
            );

        const idsUsuario =
            usuarios.rows.map(
                r => Number(r.id)
            );

        console.log(
            `    ${idsUsuario.length} usuarios adicionales`
        );

        const servidores =
            await client.query(
                `
                INSERT INTO servers
                (user_id, name)
                SELECT u,
                       'volumen-u' || u::text
                              || '-s' || g::text
                FROM unnest($1::int[]) AS u
                CROSS JOIN LATERAL
                     generate_series(1, $2) g
                RETURNING id, user_id
                `,
                [
                    idsUsuario,
                    SERVIDORES_POR_USUARIO
                ]
            );

        const idsServidor =
            servidores.rows.map(
                r => Number(r.id)
            );

        const servidorDeUsuario =
            new Map(
                servidores.rows.map(
                    r => [
                        Number(r.id),
                        Number(r.user_id)
                    ]
                )
            );

        /**
         * Un agente por servidor, como en el sistema real: un
         * servidor tiene como mucho un agente.
         */
        const agentes =
            await client.query(
                `
                INSERT INTO agents
                (server_id, agent_token, agent_secret)
                SELECT s,
                       'agt_vol_' || s::text,
                       'secreto_vol_' || s::text
                FROM unnest($1::int[]) AS s
                RETURNING id
                `,
                [idsServidor]
            );

        const idsAgente =
            agentes.rows.map(
                r => Number(r.id)
            );

        const agenteObjetivo =
            idsAgente[6] ??
            idsAgente[0];

        const servidorObjetivo =
            idsServidor[2] ??
            idsServidor[0];

        /**
         * El usuario se toma del servidor objetivo, para que la
         * consulta de ownership lo encuentre de verdad.
         */
        const usuarioObjetivo =
            servidorDeUsuario.get(
                servidorObjetivo
            ) ?? usuario;

        await client.query(
            `
            INSERT INTO server_metrics
            (agent_id, cpu_usage, ram_usage,
             disk_usage, created_at)
            SELECT $1,
                   (g % 100)::numeric,
                   (g % 80)::numeric,
                   (g % 60)::numeric,
                   NOW() - (g || ' seconds')::interval
            FROM generate_series(1, $2) g
            `,
            [
                agenteObjetivo,
                FILAS_METRICAS
            ]
        );

        await client.query(
            `
            INSERT INTO alerts
            (server_id, type, message, created_at)
            SELECT $1,
                   (ARRAY['CPU_HIGH','RAM_HIGH',
                          'DISK_HIGH'])[(g % 3) + 1],
                   'alerta de volumen',
                   NOW() - (g || ' seconds')::interval
            FROM generate_series(1, $2) g
            `,
            [
                servidorObjetivo,
                FILAS_ALERTAS
            ]
        );

        /**
         * Los comandos se reparten entre TODOS los agentes, con
         * unos pocos por agente. Ponerlos todos en uno solo haria
         * que el recorrido por clave primaria acertara siempre y
         * el test daria un falso negativo.
         */
        await client.query(
            `
            INSERT INTO agent_commands
            (agent_id, command_type, payload, status)
            SELECT a,
                   'PING',
                   '{}',
                   CASE WHEN g % 5 = 0
                        THEN 'COMPLETED'
                        ELSE 'PENDING'
                   END
            FROM unnest($1::int[]) AS a
            CROSS JOIN LATERAL
                 generate_series(1, $2) g
            `,
            [
                idsAgente,
                FILAS_COMANDOS_POR_AGENTE
            ]
        );

        await client.query("ANALYZE");

        console.log(
            `    ${idsServidor.length} servidores, ` +
            `${idsAgente.length} agentes, ` +
            `${FILAS_METRICAS} metricas, ` +
            `${FILAS_ALERTAS} alertas, ` +
            `${idsAgente.length * FILAS_COMANDOS_POR_AGENTE} comandos`
        );

        console.log(`\n${linea()}`);
        console.log(
            "[3] Plan de cada consulta con volumen"
        );

        const sustituciones = {
            $AGENTE: String(agenteObjetivo),
            $SERVIDOR: String(servidorObjetivo),
            $USUARIO: String(usuarioObjetivo)
        };

        let fallos = 0;

        for (
            const consulta of CONSULTAS
        ) {

            const sql = consulta.sql.replace(
                /\$(AGENTE|SERVIDOR|USUARIO)/g,
                (_, clave) =>
                    sustituciones[`$${clave}`]
            );

            const plan =
                await client.query(
                    `EXPLAIN ${sql}`
                );

            const texto = plan.rows
                .map(r => r["QUERY PLAN"])
                .join("\n");

            const usa = planUsaIndice(
                texto,
                consulta.indices ?? consulta.indice
            );

            const etiqueta =
                consulta.indices
                    ? consulta.indices.join(
                        " o "
                    )
                    : consulta.indice;

            console.log(
                `\n  ${consulta.nombre}`
            );

            console.log(
                `    ${usa ? "USA" : "NO USA"} ` +
                etiqueta
            );

            if (!usa) {
                fallos += 1;
            }

            for (
                const fila of plan.rows
            ) {
                console.log(
                    `      ${fila["QUERY PLAN"]}`
                );
            }

        }

        console.log(`\n${linea("=")}`);

        if (fallos) {
            console.log(
                `RESULTADO: ${fallos} consulta(s) ` +
                "no aprovechan su indice\n"
            );
        } else {
            console.log(
                "RESULTADO: todas las consultas " +
                "aprovechan su indice\n"
            );
        }

        await client.query("ROLLBACK");

        console.log(
            "volumen deshecho (ROLLBACK)"
        );

        client.release();

        process.exit(fallos ? 1 : 0);

    } catch (e) {

        await client.query("ROLLBACK");

        client.release();

        console.error(
            "\nfallo:", e.message
        );
        process.exit(1);

    }

}

main()
    .then(() => closeTestPool())
    .catch(() => process.exit(1));