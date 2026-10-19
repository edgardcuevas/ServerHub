const pool = require("../config/db");

/**
 * Ventana del promedio del dashboard: la ultima hora.
 *
 * El frontend lo pinta como "CPU promedio" con umbrales de
 * aviso en 60 y 85, o sea como el estado actual. Sin ventana,
 * un servidor apagado 89 dias aparecia casi a cero.
 *
 * Medido con 100 agentes y 90 dias: de 600 ms a 10 ms.
 */
const VENTANA_POR_DEFECTO_HORAS = 1;

/**
 * Horas de ventana, configurable con DASHBOARD_WINDOW_HOURS.
 * Un valor vacio, no numerico o no positivo cae en el valor por
 * defecto: si una variable mal puesta devolviera NaN, la
 * consulta podria acabar mostrando el historico entero.
 */
function ventanaHoras() {

    const horas =
        Number(
            process.env.DASHBOARD_WINDOW_HOURS
        );

    if (
        !Number.isFinite(horas) ||
        horas <= 0
    ) {

        return VENTANA_POR_DEFECTO_HORAS;

    }

    return horas;

}

async function getDashboard(userId) {

    const serversResult = await pool.query(
        `
        SELECT
            s.id,
            a.last_seen
        FROM servers s
        LEFT JOIN agents a
            ON a.server_id = s.id
        WHERE s.user_id = $1
        `,
        [userId]
    );

    const servers = serversResult.rows;

    let onlineServers = 0;
    let offlineServers = 0;

    const twoMinutes = 2 * 60 * 1000;

    for (const server of servers) {

        if (!server.last_seen) {

            offlineServers++;
            continue;

        }

        const diff =
            Date.now() -
            new Date(server.last_seen).getTime();

        if (diff <= twoMinutes) {
            onlineServers++;
        } else {
            offlineServers++;
        }

    }

    const agentsResult = await pool.query(
        `
        SELECT COUNT(*) AS total
        FROM agents a
        INNER JOIN servers s
            ON s.id = a.server_id
        WHERE s.user_id = $1
        `,
        [userId]
    );

    /**
     * La ventana se pasa como parametro, no escrita en el SQL.
     * El filtro va en created_at, la columna que indexan
     * idx_server_metrics_created_at y la segunda de
     * idx_server_metrics_agent_created.
     */
    const metricsResult = await pool.query(
        `
        SELECT
            AVG(cpu_usage) AS avg_cpu,
            AVG(ram_usage) AS avg_ram,
            AVG(disk_usage) AS avg_disk
        FROM server_metrics sm
        INNER JOIN agents a
            ON a.id = sm.agent_id
        INNER JOIN servers s
            ON s.id = a.server_id
        WHERE s.user_id = $1
        AND sm.created_at >
            CURRENT_TIMESTAMP - ($2 || ' hours')::interval
        `,
        [
            userId,
            String(ventanaHoras())
        ]
    );

    const metricas =
        metricsResult.rows[0];

    return {
        totalServers: servers.length,

        onlineServers,

        offlineServers,

        totalAgents: Number(
            agentsResult.rows[0].total
        ),

        avgCpu: Number(
            Number(
                metricas.avg_cpu || 0
            ).toFixed(2)
        ),

        avgRam: Number(
            Number(
                metricas.avg_ram || 0
            ).toFixed(2)
        ),

        avgDisk: Number(
            Number(
                metricas.avg_disk || 0
            ).toFixed(2)
        ),

        /**
         * Se devuelve la ventana usada. Sin esto, el frontend
         * rotula el numero sin decir sobre que periodo se
         * calculo, que es justo la confusion que la ventana
         * viene a resolver.
         */
        ventanaHoras: ventanaHoras()
    };

}

module.exports = {
    getDashboard,
    ventanaHoras,
    VENTANA_POR_DEFECTO_HORAS
};
