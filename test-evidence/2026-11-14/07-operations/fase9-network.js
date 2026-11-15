require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const fs = require("fs");
const pg = require(path.join(BACKEND, "node_modules/pg"));
const pool = new pg.Pool({ host: "localhost", port: 5432, database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
const { execFileSync } = require("child_process");
const alertService = require(path.join(BACKEND, "src/services/alert.service"));
const results = [];
function log(id, desc, ok, detail) { results.push({ id, desc, ok: Boolean(ok), detail: String(detail ?? "") }); console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${detail}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VBox = (args) => execFileSync("C:/Program Files/Oracle/VirtualBox/VBoxManage.exe", args, { encoding: "utf8", timeout: 30000 });

(async () => {
    const S = 25;
    // turn off
    VBox(["controlvm", "ServerHub-Test", "setlinkstate1", "off"]);
    console.log("Network OFF");
    let alertId = null;
    const start = Date.now();
    // wait up to 8 min for AGENT_OFFLINE alert
    while (Date.now() - start < 8 * 60 * 1000) {
        const r = await pool.query("SELECT id FROM alerts WHERE server_id=$1 AND type='AGENT_OFFLINE' AND is_resolved=false ORDER BY id DESC LIMIT 1", [S]);
        if (r.rows.length > 0) { alertId = r.rows[0].id; break; }
        await sleep(15000);
    }
    log("F9-03a", "Corte de red genera AGENT_OFFLINE", !!alertId, `alert_id=${alertId} wait=${Math.round((Date.now()-start)/1000)}s`);

    // turn on
    VBox(["controlvm", "ServerHub-Test", "setlinkstate1", "on"]);
    console.log("Network ON");
    // wait for agent last_seen update
    const pre = (await pool.query("SELECT last_seen FROM agents WHERE server_id=$1", [S])).rows[0].last_seen;
    let recovered = false;
    for (let i = 0; i < 40; i++) {
        await sleep(5000);
        const row = (await pool.query("SELECT last_seen FROM agents WHERE server_id=$1", [S])).rows[0];
        if (row && row.last_seen && new Date(row.last_seen) > new Date(pre)) { recovered = true; break; }
    }
    log("F9-03b", "Agente se recupera tras reconexion", recovered, `last_seen=${(await pool.query("SELECT last_seen FROM agents WHERE server_id=$1", [S])).rows[0].last_seen}`);

    // resolve alert
    const resumen = await alertService.checkOfflineAgents();
    const resolved = (resumen && resumen.resolved) || 0;
    const alertRow = alertId ? (await pool.query("SELECT is_resolved,resolved_at FROM alerts WHERE id=$1", [alertId])).rows[0] : null;
    log("F9-03c", "Alerta AGENT_OFFLINE se resuelve", alertRow && alertRow.is_resolved, `resolved_count=${resolved} alert_resolved=${alertRow && alertRow.is_resolved} at=${alertRow && alertRow.resolved_at}`);

    await pool.end();
    const fail = results.filter((r) => !r.ok).length;
    console.log(`\nRESUMEN F9-03 total=${results.length} fail=${fail}`);
    fs.writeFileSync(path.join(__dirname, "fase9-network-resultados.json"), JSON.stringify(results, null, 2));
})().catch(async (e) => {
    // ensure network on
    try { VBox(["controlvm", "ServerHub-Test", "setlinkstate1", "on"]); } catch { }
    console.error("ERROR", e.stack || e.message);
    try { await pool.end(); } catch { }
    process.exit(1);
});
