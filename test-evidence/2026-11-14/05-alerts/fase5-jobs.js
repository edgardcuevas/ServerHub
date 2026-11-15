/** Fase 5: jobs de umbrales, duplicados, resolucion y limpieza de metricas. */
const path = require("path");
const pool = require(path.resolve("src/config/db"));
const alertService = require(path.resolve("src/services/alert.service"));
const { cleanupOldMetrics } = require(path.resolve("src/services/metrics-cleanup.service"));

const S = 25, A = 21;
const out = [];
function log(id, desc, ok, detail) {
    out.push({ id, desc, ok, detail });
    console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${detail}`);
}

(async () => {
    const orig = (await pool.query("SELECT cpu_threshold,ram_threshold,disk_threshold FROM servers WHERE id=$1", [S])).rows[0];

    // F5-04/06/07: forzar umbral 1% para generar las tres alertas
    await pool.query("UPDATE servers SET cpu_threshold=1, ram_threshold=1, disk_threshold=1 WHERE id=$1", [S]);
    const s1 = await alertService.evaluateMetricAlerts();
    console.log("run1:", JSON.stringify(s1));
    const activas = (await pool.query(
        "SELECT type FROM alerts WHERE server_id=$1 AND is_resolved=false ORDER BY type", [S])).rows.map(r => r.type);
    const tres = ["CPU_HIGH", "DISK_HIGH", "RAM_HIGH"].every(t => activas.includes(t));
    log("F5-04/06/07", "Alertas CPU/RAM/DISK generadas", tres, `created=${s1.created} activas=${activas.join(",")}`);

    // F5-10: repetir no duplica
    const s2 = await alertService.evaluateMetricAlerts();
    const dup = (await pool.query(
        "SELECT type, count(*) c FROM alerts WHERE server_id=$1 AND is_resolved=false GROUP BY type HAVING count(*)>1", [S])).rows;
    log("F5-10", "Sin duplicados al repetir", dup.length === 0, `created_run2=${s2.created} duplicados=${dup.length}`);

    // F5-05: restaurar umbrales y resolver
    await pool.query("UPDATE servers SET cpu_threshold=$2, ram_threshold=$3, disk_threshold=$4 WHERE id=$1",
        [S, orig.cpu_threshold, orig.ram_threshold, orig.disk_threshold]);
    const s3 = await alertService.evaluateMetricAlerts();
    const pend = (await pool.query(
        "SELECT count(*)::int c FROM alerts WHERE server_id=$1 AND is_resolved=false AND type IN ('CPU_HIGH','RAM_HIGH','DISK_HIGH')", [S])).rows[0].c;
    log("F5-05", "Alertas resueltas al restaurar umbrales", pend === 0, `resolved=${s3.resolved} pendientes=${pend}`);

    // F5-14: metrica antigua se elimina
    const ins = await pool.query(
        "INSERT INTO server_metrics (agent_id,cpu_usage,ram_usage,disk_usage,created_at) VALUES ($1,1,1,1, now() - interval '100 days') RETURNING id", [A]);
    const oldId = ins.rows[0].id;
    const deleted = await cleanupOldMetrics();
    const still = (await pool.query("SELECT count(*)::int c FROM server_metrics WHERE id=$1", [oldId])).rows[0].c;
    log("F5-14", "Limpieza de metricas >90 dias", deleted >= 1 && still === 0, `borradas=${deleted} id_viejo_existe=${still}`);

    await pool.end();
    console.log("RESUMEN", JSON.stringify({ total: out.length, fail: out.filter(o => !o.ok).length }));
})().catch(async e => { console.error("ERROR", e.message); try { await pool.end(); } catch { } process.exit(1); });
