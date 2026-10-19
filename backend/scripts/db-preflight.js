/**
 * Preflight de la base de datos.
 *
 * SOLO LECTURA. No crea, no altera y no borra nada.
 *
 * Para que sirve
 *
 * Antes de crear un indice hay que saber cuales hay. Un indice
 * que ya existe se ignora con IF NOT EXISTS, pero uno que no
 * hace falta se crea y ocupa espacio de escritura y memoria para
 * nada. Este script responde a las preguntas que hay que hacer
 * antes de decidir:
 *
 *   - Que tablas existen y con que columnas.
 *   - Que indices hay y sobre que columnas.
 *   - Cuantas filas tiene cada tabla.
 *   - Que plan elige PostgreSQL para las consultas mas caras.
 *
 * Uso: node scripts/db-preflight.js
 *
 * IMPORTANTE
 *
 * Apunta a la base de pruebas, porque es la unica a la que se
 * tiene acceso. Para inspeccionar la base de produccion hay que
 * cambiar DATABASE_URL_TEST por DATABASE_URL en el entorno, y
 * solo para LEER. El script no escribe nada, pero conviene
 *人員 revisarlo antes de ejecutarlo contra datos reales.
 */

const {
    verifyTestConnection,
    getTestPool,
    closeTestPool
} = require("../tests/helpers/database.helper");

/**
 * Consultas que mas se repiten o mas filas tocan. Son las que
 * hacen que el sistema escale mal si no estan indexadas.
 *
 * Cada una va con una nota de por que importa.
 */
const CONSULTAS_CRITICAS = [
    {
        nombre: "dashboard: medias globales de metricas",
        porQue:
            "Se ejecuta cada 20 segundos por usuario y " +
            "agrega TODA la tabla server_metrics, sin " +
            "ventana temporal. Es la mas cara del sistema.",
        sql: `
            SELECT
                AVG(cpu_usage) AS avg_cpu,
                AVG(ram_usage) AS avg_ram,
                AVG(disk_usage) AS avg_disk
            FROM server_metrics sm
            INNER JOIN agents a ON a.id = sm.agent_id
            INNER JOIN servers s ON s.id = a.server_id
            WHERE s.user_id = 1
        `
    },
    {
        nombre: "dashboard: servidores con su ultimo contacto",
        porQue:
            "Se ejecuta en la misma pantalla que el " +
            "anterior, por cada usuario.",
        sql: `
            SELECT s.id, a.last_seen
            FROM servers s
            LEFT JOIN agents a ON a.server_id = s.id
            WHERE s.user_id = 1
        `
    },
    {
        nombre: "metricas de un servidor (ultimas 100)",
        porQue:
            "Filtra por servidor y ordena por fecha. Sin " +
            "indice recorrido secuencial.",
        sql: `
            SELECT sm.cpu_usage, sm.ram_usage,
                   sm.disk_usage, sm.created_at
            FROM server_metrics sm
            WHERE sm.agent_id IN (
                SELECT id FROM agents
                WHERE server_id = 1
            )
            ORDER BY sm.created_at DESC
            LIMIT 100
        `
    },
    {
        nombre: "ultima metrica de un agente",
        porQue:
            "Se ejecuta cada 15 segundos por cada servidor " +
            "abierto en el navegador.",
        sql: `
            SELECT cpu_usage, ram_usage, disk_usage,
                   created_at
            FROM server_metrics
            WHERE agent_id = 1
            ORDER BY created_at DESC
            LIMIT 1
        `
    },
    {
        nombre: "alertas activas de un usuario",
        porQue:
            "No tiene LIMIT: con muchas alertas acumula " +
            "historia sin acotar.",
        sql: `
            SELECT a.*
            FROM alerts a
            INNER JOIN servers s ON s.id = a.server_id
            WHERE s.user_id = 1
            AND a.is_resolved = false
            ORDER BY a.created_at DESC
        `
    },
    {
        nombre: "alerta abierta de un servidor y tipo",
        porQue:
            "Se ejecuta en CADA muestra de metricas, tres " +
            "veces por muestra (cpu, ram, disco).",
        sql: `
            SELECT id FROM alerts
            WHERE server_id = 1
            AND type = 'CPU_HIGH'
            AND is_resolved = false
        `
    },
    {
        nombre: "agentes para la deteccion de offline",
        porQue:
            "Lee TODOS los agentes y despues el servicio " +
            "los recorre en JavaScript, con dos consultas " +
            "por cada uno.",
        sql: `
            SELECT a.id, a.server_id, a.last_seen
            FROM agents a
        `
    },
    {
        nombre: "agente por servidor (ownership)",
        porQue:
            "Se ejecuta en casi todas las rutas de servidor.",
        sql: `
            SELECT a.id, a.version, a.last_seen
            FROM agents a
            INNER JOIN servers s ON s.id = a.server_id
            WHERE s.id = 1 AND s.user_id = 1
        `
    }
];

/**
 * Tablas que el backend consulta o escribe. El script lista
 * todas las que existen en la base; esta lista solo se usa para
 * avisar de las que falten.
 */
const TABLAS_ESPERADAS = [
    "users",
    "servers",
    "registration_keys",
    "agents",
    "server_metrics",
    "alerts",
    "admin_sessions",
    "agent_commands",
    "audit_logs",
    "file_transfers"
];

function linea(caracter = "-", largo = 78) {
    return caracter.repeat(largo);
}

async function main() {

    const info =
        await verifyTestConnection();

    console.log(
        `\nPREFLIGHT DE LA BASE  (${info.database})`
    );
    console.log(linea("="));

    const pool = getTestPool();

    console.log("\n[1] Tablas");

    const tablas =
        await pool.query(
            `
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
            AND table_type = 'BASE TABLE'
            ORDER BY table_name
            `
        );

    const existentes = new Set(
        tablas.rows.map(
            r => r.table_name
        )
    );

    console.log(
        `  ${existentes.size} tablas`
    );

    for (
        const esperada of TABLAS_ESPERADAS
    ) {

        const falta =
            !existentes.has(esperada);

        console.log(
            `    ${falta ? "FALTA" : "ok   "}  ` +
            esperada
        );

    }

    const sobrantes = [...existentes]
        .filter(
            t =>
                !TABLAS_ESPERADAS.includes(t)
        );

    if (sobrantes.length) {
        console.log(
            `    otras: ${sobrantes.join(", ")}`
        );
    }

    console.log(`\n${linea()}`);
    console.log("[2] Tamano de cada tabla");

    for (
        const tabla of
        [...existentes].sort()
    ) {

        const r =
            await pool.query(
                `SELECT COUNT(*)::int AS n FROM "${tabla}"`
            );

        console.log(
            `  ${String(r.rows[0].n).padStart(10)}  ` +
            tabla
        );

    }

    console.log(`\n${linea()}`);
    console.log("[3] Indices");

    const indices =
        await pool.query(
            `
            SELECT tablename, indexname, indexdef
            FROM pg_indexes
            WHERE schemaname = 'public'
            ORDER BY tablename, indexname
            `
        );

    const porTabla =
        new Map();

    for (
        const fila of indices.rows
    ) {

        if (
            !porTabla.has(
                fila.tablename
            )
        ) {
            porTabla.set(
                fila.tablename,
                []
            );
        }

        porTabla.get(
            fila.tablename
        ).push(fila);

    }

    for (
        const [tabla, filas] of
        porTabla
    ) {

        console.log(
            `  ${tabla}`
        );

        for (
            const fila of filas
        ) {

            const unico =
                fila.indexdef.includes(
                    "UNIQUE INDEX"
                )
                    ? " [unico]"
                    : "";

            const columnas =
                fila.indexdef
                    .replace(
                        /.*USING btree \((.*)\).*/s,
                        "$1"
                    )
                    .trim();

            console.log(
                `    ${fila.indexname}${unico}`
            );
            console.log(
                `      (${columnas})`
            );

        }

    }

    console.log(`\n${linea()}`);
    console.log(
        "[4] Plan de las consultas mas caras"
    );

    for (
        const consulta of
        CONSULTAS_CRITICAS
    ) {

        console.log(`\n  ${consulta.nombre}`);

        console.log(
            `    ${consulta.porQue}`
        );

        const plan =
            await pool.query(
                `EXPLAIN ${consulta.sql}`
            );

        for (
            const fila of plan.rows
        ) {

            console.log(
                `    ${fila["QUERY PLAN"]}`
            );

        }

        /**
         * Aviso explicito si el plan recorre la tabla entera.
         * Con tablas pequenas es la opcion mas barata y no es
         * un problema; con millones de filas, si.
         */
        const texto =
            plan.rows
                .map(
                    r => r["QUERY PLAN"]
                )
                .join("\n");

        if (
            texto.includes(
                "Seq Scan"
            )
        ) {

            const idx =
                texto.match(
                    /Seq Scan on (\w+)/s
                );

            console.log(
                `    AVISO: recorrido secuencial` +
                (idx
                    ? ` sobre ${idx[1]}`
                    : "") +
                (idx
                    ? ". Con la tabla " +
                      "grande es un problema"
                    : "")
            );

        }

    }

    console.log(`\n${linea("=")}`);
    console.log("fin del preflight\n");

}

main()
    .then(() => closeTestPool())
    .then(() => process.exit(0))
    .catch(async e => {
        console.error(
            "\nprelight fallo:",
            e.message
        );
        await closeTestPool();
        process.exit(1);
    });