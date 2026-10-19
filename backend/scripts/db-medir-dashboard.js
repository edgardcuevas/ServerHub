/**
 * Mide el coste real del dashboard, antes y despues de la
 * ventana temporal.
 *
 * QUE COMPARA
 *
 *   ANTES   el AVG sobre TODA la tabla server_metrics, que es
 *           como estaba antes de la correccion.
 *   AHORA   el mismo AVG con filtro de la ultima hora.
 *
 * POR QUE SE MIDE EN VEZ DE FIJARSELO ESTIMADO
 *
 * El planificador estima mal un rango sobre CURRENT_TIMESTAMP:
 * con estos datos dice que la version CON ventana cuesta mas
 * (3349 frente a 2398 de coste estimado). Es al reves.
 * La estimacion no sirve aqui, asi que se mide de verdad.
 *
 * QUE SE MIDE
 *
 *   BLOQUES  con BUFFERS: bloques de 8 KB tocados por la
 *           consulta entera. Es la medida honesta de I/O y
 *           siempre es un entero.
 *
 *   FILAS    las del nodo que lee server_metrics, que es el
 *           unico que toca datos de esa tabla.
 *
 *   TIEMPO   se ejecuta dos veces y se informa de la segunda:
 *           la primera paga la cache fria y no dice nada sobre
 *           el coste sostenido, que es el que importa cuando
 *           el frontend refresca cada 20 segundos.
 *
 * Uso: node scripts/db-medir-dashboard.js
 */

const {
    verifyTestConnection,
    getTestPool,
    closeTestPool
} = require("../tests/helpers/database.helper");

const AGENTES = 100;
const MUESTRAS_POR_AGENTE = 3000;
const HORAS_HISTORIA = 2160;
const VENTANA_HORAS = 1;

const CONSULTA_ANTES = `
    SELECT AVG(cpu_usage), AVG(ram_usage),
           AVG(disk_usage)
    FROM server_metrics sm
    INNER JOIN agents a ON a.id = sm.agent_id
    INNER JOIN servers s ON s.id = a.server_id
    WHERE s.user_id = $1
`;

const CONSULTA_AHORA = `
    SELECT AVG(cpu_usage), AVG(ram_usage),
           AVG(disk_usage)
    FROM server_metrics sm
    INNER JOIN agents a ON a.id = sm.agent_id
    INNER JOIN servers s ON s.id = a.server_id
    WHERE s.user_id = $1
    AND sm.created_at >
        CURRENT_TIMESTAMP - INTERVAL '${VENTANA_HORAS} hour'
`;

function linea(c = "-", n = 74) {
    return c.repeat(n);
}

function formatea(n) {
    return Number(n).toLocaleString("es");
}

/**
 * Bloques de 8 KB leidos por la consulta entera, tomados del
 * nodo raiz: los hijos ya estan contabilizados ahi.
 */
function bloquesLeidos(plan) {
    return (
        (plan["Shared Read Blocks"] ?? 0) +
        (plan["Shared Hit Blocks"] ?? 0)
    );
}

/**
 * El nodo que lee server_metrics, con sus filas y su condicion.
 *
 * "Actual Rows" del nodo raiz no sirve: en un agregado siempre
 * es 1, y haria creer que las dos consultas leen lo mismo.
 */
function nodoDeMetricas(plan) {

    if (
        plan["Relation Name"] ===
            "server_metrics"
    ) {

        return {
            filas: plan["Actual Rows"],
            tipo: plan["Node Type"],
            condicion:
                plan["Index Cond"] ??
                plan["Filter"] ??
                "-"
        };

    }

    for (
        const hijo of plan.Plans ?? []
    ) {

        const r = nodoDeMetricas(hijo);

        if (r) {
            return r;
        }

    }

    return null;
}

/**
 * Ejecuta varias veces y se queda con la mediana.
 *
 * Con una sola ejecucion el numero no significa nada: la
 * primera vez se paga la cache de disco y el planificador
 * puede elegir otro plan segun lo que este en memoria. Medido
 * asi, la misma consulta daba 8x y 130x de mejora en dos
 * ejecuciones seguidas.
 *
 * La mediana de cinco descarta el arranque y se queda con el
 * comportamiento sostenido, que es el que importa: el
 * dashboard se pide cada 20 segundos y por usuario.
 */
const EJECUCIONES = 5;

async function medir(
    client,
    sql,
    params
) {

    const tiempos = [];

    const bloques = [];

    let nodo = null;

    for (
        let i = 0; i < EJECUCIONES; i += 1
    ) {

        const r =
            await client.query(
                `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`,
                params
            );

        const resumen =
            r.rows[0]["QUERY PLAN"][0];

        tiempos.push(
            resumen["Execution Time"]
        );

        bloques.push(
            bloquesLeidos(resumen.Plan)
        );

        nodo =
            nodoDeMetricas(
                resumen.Plan
            );

    }

    tiempos.sort((a, b) => a - b);
    bloques.sort((a, b) => a - b);

    const mediana =
        tiempos[
            Math.floor(tiempos.length / 2)
        ];

    return {
        ms: mediana,
        bloques:
            bloques[
                Math.floor(bloques.length / 2)
            ],
        filas: nodo?.filas ?? 0,
        tipo: nodo?.tipo ?? "-",
        condicion: nodo?.condicion ?? "-"
    };

}

function mostrar(
    titulo,
    m
) {

    console.log(`\n  ${titulo}`);

    console.log(
        `    filas de server_metrics: ` +
        formatea(m.filas)
    );

    console.log(
        `    bloques de 8 KB: ` +
        formatea(m.bloques)
    );

    console.log(
        `    tiempo: ${m.ms} ms`
    );

    console.log(
        `    como lo lee: ${m.tipo}`
    );

    console.log(
        `    ${m.condicion}`
    );

}

async function main() {

    const info =
        await verifyTestConnection();

    console.log(
        `\nCoste del dashboard  (${info.database})`
    );
    console.log(linea("="));

    const pool = getTestPool();

    /**
     * Los indices tienen que existir antes de medir: el
     *Dashboard mejora justo porque los hay.
     */
    const fs = require("node:fs");
    const path = require("node:path");

    for (
        const nombre of
        [
            "20261018_agent_commands_polling_index.sql",
            "20261018_performance_indexes.sql"
        ]
    ) {

        await pool.query(
            fs.readFileSync(
                path.resolve(
                    __dirname,
                    "..",
                    "migrations",
                    nombre
                ),
                "utf8"
            )
        );

    }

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

        await client.query(
            `
            INSERT INTO servers
            (user_id, name)
            SELECT $1, 'medida-' || g
            FROM generate_series(1, $2) g
            RETURNING id
            `,
            [
                usuario,
                AGENTES
            ]
        );

        const ids = (
            await client.query(
                `
                SELECT id FROM servers
                WHERE name LIKE 'medida-%'
                AND user_id = $1
                `,
                [usuario]
            )
        ).rows.map(
            r => Number(r.id)
        );

        await client.query(
            `
            INSERT INTO agents
            (server_id, agent_token, agent_secret)
            SELECT s,
                   'agt_med_' || s::text,
                   'secreto_med_' || s::text
            FROM unnest($1::int[]) AS s
            RETURNING id
            `,
            [ids]
        );

        const idsAgente = (
            await client.query(
                `
                SELECT id FROM agents
                WHERE agent_token LIKE 'agt_med_%'
                ORDER BY id DESC
                LIMIT $1
                `,
                [AGENTES]
            )
        ).rows.map(
            r => Number(r.id)
        );

        /**
         * Las muestras se reparten a lo largo de 90 dias,
         * que es lo que retiene el sistema. Si todas fueran
         * "ahora", la ventana de una hora las incluiria todas
         * y la comparacion no distinguiria nada.
         */
        await client.query(
            `
            INSERT INTO server_metrics
            (agent_id, cpu_usage, ram_usage,
             disk_usage, created_at)
            SELECT a,
                   (g % 100)::numeric,
                   (g % 80)::numeric,
                   (g % 60)::numeric,
                   NOW() - (
                       (g::numeric * ($2 * 3600) /
                        $3::numeric) ||
                       ' seconds'
                   )::interval
            FROM unnest($1::int[]) AS a
            CROSS JOIN LATERAL
                 generate_series(1, $4) g
            `,
            [
                idsAgente,
                HORAS_HISTORIA,
                MUESTRAS_POR_AGENTE,
                MUESTRAS_POR_AGENTE
            ]
        );
        await client.query("ANALYZE");

        const total =
            idsAgente.length *
            MUESTRAS_POR_AGENTE;

        console.log(
            `\n  ${AGENTES} agentes, ` +
            `${formatea(total)} metricas ` +
            `repartidas en ${HORAS_HISTORIA} h`
        );

        console.log(
            `\n${linea()}\n  Medicion en caliente`
        );

        const antes = await medir(
            client,
            CONSULTA_ANTES,
            [usuario]
        );

        const ahora = await medir(
            client,
            CONSULTA_AHORA,
            [usuario]
        );

        mostrar(
            "ANTES (sin ventana)",
            antes
        );

        mostrar(
            `AHORA (ventana de ${VENTANA_HORAS} h)`,
            ahora
        );

        console.log(`\n${linea("=")}`);

        const menosFilas =
            antes.filas > 0
                ? (
                    (1 -
                        ahora.filas / antes.filas) *
                    100
                ).toFixed(1)
                : "?";

        console.log(
            `  Filas leidas: ${menosFilas}% menos`
        );

        console.log(
            `  I/O: ${(
                antes.bloques /
                Math.max(1, ahora.bloques)
            ).toFixed(1)}x menos bloques`
        );

        console.log(
            `  Tiempo: ${(
                antes.ms / Math.max(1, ahora.ms)
            ).toFixed(1)}x mas rapido`
        );

        console.log(
            "\n  Con 100 agentes y 90 dias de " +
            "historico, el frontend lo pide\n  " +
            "cada 20 segundos y por usuario.\n"
        );

        await client.query("ROLLBACK");

        console.log(
            "  datos de prueba deshechos " +
            "(ROLLBACK)"
        );

        client.release();
        process.exit(0);

    } catch (e) {

        await client.query("ROLLBACK");

        client.release();

        console.error("\nfallo:", e.message);
        process.exit(1);

    }

}

main()
    .then(() => closeTestPool())
    .catch(() => process.exit(1));
