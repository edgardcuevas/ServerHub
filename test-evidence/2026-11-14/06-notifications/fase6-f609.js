/**
 * F6-09 (verificacion corregida): al borrar un canal, la FK ON DELETE CASCADE
 * elimina su historial de outbox. Lo correcto es comprobar (a) la cascada y
 * (b) que ya no se encolan eventos nuevos.
 */
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pool = require(path.join(BACKEND, "src/config/db"));
const alertService = require(path.join(BACKEND, "src/services/alert.service"));
const notificationService = require(path.join(BACKEND, "src/services/notification.service"));
const channelService = require(path.join(BACKEND, "src/services/notification-channel.service"));

const S = 25, U = 11;
const out = [];
function log(id, desc, ok, detail) {
    out.push({ id, desc, ok: Boolean(ok), detail });
    console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${detail}`);
}
const count = async (sql, p) => (await pool.query(sql, p)).rows[0].c;

(async () => {
    const orig = (await pool.query("SELECT cpu_threshold,ram_threshold,disk_threshold FROM servers WHERE id=$1", [S])).rows[0];
    await pool.query("UPDATE servers SET cpu_threshold=1,ram_threshold=1,disk_threshold=1 WHERE id=$1", [S]);
    const resumen = await alertService.evaluateMetricAlerts();

    const channel = await channelService.createChannel(U, {
        type: "webhook", name: "E2E F6-09 temporal",
        config: { url: "https://httpbin.org/post", format: "generic" }
    });
    const encoladas = await notificationService.enqueueAlertEvents(resumen);
    const antes = await count("SELECT count(*)::int c FROM notification_outbox WHERE channel_id=$1", [channel.id]);
    log("F6-09c", "Canal activo encola eventos", resumen.created >= 3 && encoladas >= 3 && antes >= 3,
        `created=${resumen.created} encoladas=${encoladas} outbox_canal=${antes}`);

    await channelService.deleteChannel(U, channel.id);
    const despues = await count("SELECT count(*)::int c FROM notification_outbox WHERE channel_id=$1", [channel.id]);
    const otraVez = await notificationService.enqueueAlertEvents(resumen);
    log("F6-09d", "Borrar canal elimina su outbox (cascada) y corta el encolado",
        despues === 0 && otraVez === 0,
        `outbox_tras_borrar=${despues} encoladas_sin_canal=${otraVez}`);

    await pool.query("UPDATE servers SET cpu_threshold=$2,ram_threshold=$3,disk_threshold=$4 WHERE id=$1",
        [S, orig.cpu_threshold, orig.ram_threshold, orig.disk_threshold]);
    const resuelto = await alertService.evaluateMetricAlerts();
    const encoladasResueltas = await notificationService.enqueueAlertEvents(resuelto);
    log("F6-09e", "Sin canales tampoco se encolan las resoluciones",
        encoladasResueltas === 0,
        `resolved=${resuelto.resolved} encoladas=${encoladasResueltas}`);

    const canales = await count("SELECT count(*)::int c FROM notification_channels");
    const outbox = await count("SELECT count(*)::int c FROM notification_outbox");
    log("F6-09f", "Estado final limpio", canales === 0 && outbox === 0,
        `canales=${canales} outbox=${outbox}`);

    console.log(`\nRESUMEN F6-09 total=${out.length} fail=${out.filter((o) => !o.ok).length}`);
    require("fs").writeFileSync(path.join(__dirname, "fase6-f609-resultados.json"), JSON.stringify(out, null, 2));
    await pool.end();
})().catch(async (e) => { console.error("ERROR", e.stack || e.message); try { await pool.end(); } catch { } process.exit(1); });
