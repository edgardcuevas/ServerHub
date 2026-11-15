/** Fase 5c: supresion de alertas por ventana de mantenimiento. */
const path = require("path");
const pool = require(path.resolve("src/config/db"));
const alertService = require(path.resolve("src/services/alert.service"));
const maintenance = require(path.resolve("src/services/maintenance.service"));

const S = 25, U = 11;
const out = [];
function log(id, desc, ok, detail) {
    out.push({ id, desc, ok, detail });
    console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${detail}`);
}

(async () => {
    const orig = (await pool.query("SELECT cpu_threshold,ram_threshold,disk_threshold FROM servers WHERE id=$1", [S])).rows[0];
    const now = Date.now();
    const win = await maintenance.createWindow(U, S, {
        startsAt: new Date(now - 5 * 60000).toISOString(),
        endsAt: new Date(now + 15 * 60000).toISOString(),
        reason: "E2E supresion"
    });
    log("F5-11a", "Ventana creada por servicio", !!win.id, `id=${win.id}`);

    await pool.query("UPDATE servers SET cpu_threshold=1,ram_threshold=1,disk_threshold=1 WHERE id=$1", [S]);
    const s1 = await alertService.evaluateMetricAlerts();
    log("F5-11b", "Alertas suprimidas durante mantenimiento", s1.created === 0, `created=${s1.created} resolved=${s1.resolved}`);

    await maintenance.deleteWindow(U, S, win.id);
    const s2 = await alertService.evaluateMetricAlerts();
    log("F5-12b", "Alertas reaparecen al borrar ventana", s2.created === 3, `created=${s2.created}`);

    await pool.query("UPDATE servers SET cpu_threshold=$2,ram_threshold=$3,disk_threshold=$4 WHERE id=$1",
        [S, orig.cpu_threshold, orig.ram_threshold, orig.disk_threshold]);
    const s3 = await alertService.evaluateMetricAlerts();
    log("F5-12c", "Restaurar umbrales resuelve alertas", s3.resolved === 3, `resolved=${s3.resolved}`);

    const left = (await pool.query("SELECT count(*)::int c FROM maintenance_windows WHERE server_id=$1", [S])).rows[0].c;
    log("F5-12d", "Sin ventanas residuales", left === 0, `ventanas=${left}`);

    await pool.end();
    console.log("RESUMEN", JSON.stringify({ total: out.length, fail: out.filter(o => !o.ok).length }));
})().catch(async e => { console.error("ERROR", e.message); try { await pool.end(); } catch { } process.exit(1); });
