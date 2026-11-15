/**
 * Fase 6: notificaciones.
 * - CRUD de canales por API (cookies + CSRF)
 * - Receptor publico RequestCatcher por WebSocket para ver cabeceras y firma
 * - Cola real en notification_outbox con dispatch del servicio
 * - Aislamiento entre usuarios
 *
 * No modifica codigo de la app. Solo datos de prueba reversibles.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pg = require(path.join(BACKEND, "node_modules", "pg"));

const env = {};
for (const line of fs.readFileSync(path.join(BACKEND, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
}

const pool = new pg.Pool({
    host: "localhost",
    port: 5432,
    database: env.DB_NAME || "serverhub",
    user: env.DB_USER || "postgres",
    password: env.DB_PASSWORD
});

const alertService = require(path.join(BACKEND, "src/services/alert.service"));
const notificationService = require(path.join(BACKEND, "src/services/notification.service"));
const channelService = require(path.join(BACKEND, "src/services/notification-channel.service"));

const BASE = "http://localhost:3000";
const USER_A = { email: "vm.ubuntu.20261113231104@serverhub.test", password: "VmUbuntu2026!" };
const SECRET = "E2eWebhookSecret2026!";
const MASK = channelService.SECRET_MASK;
const SERVER_ID = 25;
const USER_ID = 11;

const results = [];
function log(id, desc, ok, detail) {
    const row = { id, desc, ok: Boolean(ok), detail: String(detail ?? "") };
    results.push(row);
    console.log(`[${row.ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${row.detail}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- cliente HTTP con cookies y CSRF ---------------- */
class Client {
    constructor() {
        this.cookies = new Map();
        this.csrf = null;
    }
    store(res) {
        const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
        for (const raw of list) {
            const first = raw.split(";")[0];
            const idx = first.indexOf("=");
            if (idx > 0) this.cookies.set(first.slice(0, idx), first.slice(idx + 1));
        }
        if (this.cookies.has("sh_csrf")) this.csrf = this.cookies.get("sh_csrf");
    }
    cookieHeader() {
        return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    async request(method, path, body, extraHeaders = {}) {
        const headers = { ...extraHeaders };
        if (this.cookieHeader()) headers.Cookie = this.cookieHeader();
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (!["GET", "HEAD", "OPTIONS"].includes(method) && this.csrf) {
            headers["X-CSRF-Token"] = this.csrf;
        }
        const res = await fetch(BASE + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            redirect: "manual"
        });
        this.store(res);
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { }
        return { status: res.status, json, text };
    }
    async login(email, password) {
        await this.request("GET", "/api/auth/csrf");
        const res = await this.request("POST", "/api/auth/login", { email, password });
        return res;
    }
}

/* ---------------- receptor publico RequestCatcher ---------------- */
class Catcher {
    constructor(name) {
        this.name = name;
        this.messages = [];
        this.ws = null;
        this.ready = new Promise((resolve, reject) => {
            const ws = new WebSocket(`wss://${name}.requestcatcher.com/init-client`);
            this.ws = ws;
            const timer = setTimeout(() => reject(new Error("WS timeout")), 20000);
            ws.onopen = () => { clearTimeout(timer); resolve(); };
            ws.onerror = () => { clearTimeout(timer); reject(new Error("WS error")); };
            ws.onmessage = (ev) => {
                try { this.messages.push(JSON.parse(String(ev.data))); } catch { }
            };
        });
    }
    async warmup() {
        await fetch(`https://${this.name}.requestcatcher.com/warmup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ warmup: true })
        });
        await sleep(500);
        this.messages.length = 0;
    }
    async waitFor(count, timeoutMs = 15000) {
        const start = Date.now();
        while (this.messages.filter((m) => m.path !== "/warmup").length < count) {
            if (Date.now() - start > timeoutMs) break;
            await sleep(200);
        }
        return this.messages.filter((m) => m.path !== "/warmup");
    }
    close() { try { this.ws && this.ws.close(); } catch { } }
}

function headerValue(msg, name) {
    const key = Object.keys(msg.headers || {}).find((k) => k.toLowerCase() === name.toLowerCase());
    if (!key) return null;
    const v = msg.headers[key];
    return Array.isArray(v) ? v[0] : v;
}
function rawBody(msg) {
    const raw = msg.raw_request || "";
    const idx = raw.indexOf("\r\n\r\n");
    return idx >= 0 ? raw.slice(idx + 4) : "";
}
function hmac(secret, body) {
    return crypto.createHmac("sha256", secret).update(body).digest("hex");
}
function isMasked(value) {
    return value === MASK;
}

/* ---------------- helpers de datos ---------------- */
async function serverThresholds() {
    return (await pool.query(
        "SELECT cpu_threshold, ram_threshold, disk_threshold FROM servers WHERE id=$1",
        [SERVER_ID]
    )).rows[0];
}
async function setThresholds(cpu, ram, disk) {
    await pool.query(
        "UPDATE servers SET cpu_threshold=$2, ram_threshold=$3, disk_threshold=$4 WHERE id=$1",
        [SERVER_ID, cpu, ram, disk]
    );
}
async function resolveActiveThresholdAlerts() {
    await setThresholds(90, 90, 90);
    return alertService.evaluateMetricAlerts();
}
async function outboxFor(channelId) {
    return (await pool.query(
        "SELECT id, alert_id, event, status, attempts, last_error, sent_at FROM notification_outbox WHERE channel_id=$1 ORDER BY id",
        [channelId]
    )).rows;
}

(async () => {
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const catcher = new Catcher(`serverhub-e2e-${stamp}`);
    await catcher.ready;
    await catcher.warmup();
    console.log(`Catcher listo: https://${catcher.name}.requestcatcher.com/hook`);

    const A = new Client();
    const loginA = await A.login(USER_A.email, USER_A.password);
    console.log(`Login A HTTP ${loginA.status} success=${loginA.json && loginA.json.success}`);

    /* ---------- F6-01 capabilities ---------- */
    {
        const r = await A.request("GET", "/api/notification-channels/capabilities");
        const c = r.json && r.json.capabilities;
        log("F6-01", "Capabilities", r.status === 200 && c && c.webhook === true && c.telegram === true && c.email === false,
            `HTTP ${r.status} ${JSON.stringify(c)}`);
    }

    /* ---------- F6-02 email sin SMTP ---------- */
    let emailChannelId = null;
    {
        const r = await A.request("POST", "/api/notification-channels", {
            type: "email", name: "E2E Email sin SMTP", config: { address: "e2e@serverhub.test" }
        });
        emailChannelId = r.json && r.json.channel && r.json.channel.id;
        log("F6-02a", "Crear canal email sin SMTP", r.status === 201 && Boolean(emailChannelId),
            `HTTP ${r.status} id=${emailChannelId}`);
        const t = await A.request("POST", `/api/notification-channels/${emailChannelId}/test`);
        const msg = (t.json && t.json.message) || "";
        log("F6-02b", "Envio email falla con error claro", t.status === 500 && /SMTP no configurado/i.test(msg),
            `HTTP ${t.status} ${msg}`);
        await A.request("DELETE", `/api/notification-channels/${emailChannelId}`);
    }

    /* ---------- F6-03 SSRF a IP privada ---------- */
    {
        const r = await A.request("POST", "/api/notification-channels", {
            type: "webhook", name: "E2E SSRF privada", config: { url: "http://192.168.1.34:4000/hook" }
        });
        const msg = (r.json && r.json.message) || "";
        log("F6-03", "Webhook a IP privada bloqueado", r.status === 400 && /privada/i.test(msg),
            `HTTP ${r.status} ${msg}`);
    }

    /* ---------- F6-04 webhook publico con secreto ---------- */
    let hookId = null;
    {
        const r = await A.request("POST", "/api/notification-channels", {
            type: "webhook", name: "E2E Webhook publico",
            config: { url: `https://${catcher.name}.requestcatcher.com/hook`, format: "generic", secret: SECRET }
        });
        hookId = r.json && r.json.channel && r.json.channel.id;
        const returned = r.json && r.json.channel && r.json.channel.config && r.json.channel.config.secret;
        const db = hookId ? (await pool.query("SELECT config FROM notification_channels WHERE id=$1", [hookId])).rows[0] : null;
        const dbSecret = db && db.config && db.config.secret;
        log("F6-04", "Crear webhook publico y enmascarar secreto",
            r.status === 201 && hookId && isMasked(returned) && dbSecret === SECRET,
            `HTTP ${r.status} id=${hookId} devuelto="${returned}" db_ok=${dbSecret === SECRET}`);
    }

    /* ---------- F6-05 test + firma HMAC verificable ---------- */
    {
        const before = catcher.messages.length;
        const r = await A.request("POST", `/api/notification-channels/${hookId}/test`);
        const msgs = await catcher.waitFor(1, 12000);
        const msg = msgs[msgs.length - 1];
        let bodyOk = false, sigOk = false, eventOk = false;
        let payload = null;
        if (msg) {
            try { payload = JSON.parse(rawBody(msg)); } catch { }
            bodyOk = Boolean(payload && payload.event === "test" && payload.alert && payload.alert.type === "TEST");
            eventOk = headerValue(msg, "X-ServerHub-Event") === "test";
            const sig = headerValue(msg, "X-ServerHub-Signature");
            sigOk = sig === `sha256=${hmac(SECRET, rawBody(msg))}`;
        }
        log("F6-05", "Test real + firma HMAC verificable",
            r.status === 200 && bodyOk && sigOk && eventOk,
            `HTTP ${r.status} recibidos=${msgs.length - before} body=${bodyOk} evento=${eventOk} firma=${sigOk}`);
        if (payload) console.log("  payload test:", JSON.stringify(payload).slice(0, 300));
    }

    /* ---------- F6-08 editar con secreto enmascarado ---------- */
    {
        const r = await A.request("PUT", `/api/notification-channels/${hookId}`, {
            name: "E2E Webhook publico editado",
            config: { url: `https://${catcher.name}.requestcatcher.com/hook`, format: "generic", secret: MASK }
        });
        const db = (await pool.query("SELECT name, config FROM notification_channels WHERE id=$1", [hookId])).rows[0];
        log("F6-08a", "Editar con secreto enmascarado conserva el anterior",
            r.status === 200 && db.config.secret === SECRET && db.name === "E2E Webhook publico editado",
            `HTTP ${r.status} nombre="${db.name}" secreto_conservado=${db.config.secret === SECRET}`);

        const before = catcher.messages.length;
        const t = await A.request("POST", `/api/notification-channels/${hookId}/test`);
        const msgs = await catcher.waitFor(1, 12000);
        const msg = msgs[msgs.length - 1];
        const sigOk = msg ? headerValue(msg, "X-ServerHub-Signature") === `sha256=${hmac(SECRET, rawBody(msg))}` : false;
        log("F6-08b", "Tras editar sigue firmando con el secreto original", t.status === 200 && sigOk,
            `HTTP ${t.status} recibidos=${msgs.length - before} firma=${sigOk}`);
    }

    /* ---------- F6-06 alerta real -> outbox sent ---------- */
    {
        await resolveActiveThresholdAlerts();
        await setThresholds(1, 1, 1);
        const resumen = await alertService.evaluateMetricAlerts();
        const encoladas = await notificationService.enqueueAlertEvents(resumen);
        const dispatch = await notificationService.dispatchPending();
        const rows = await outboxFor(hookId);
        const created = rows.filter((x) => x.event === "created");
        const allSent = created.length >= 3 && created.every((x) => x.status === "sent" && x.sent_at);
        log("F6-06a", "Alerta real encolada y enviada", resumen.created >= 3 && encoladas >= 3 && allSent,
            `created=${resumen.created} encoladas=${encoladas} dispatch=${JSON.stringify(dispatch)} outbox_sent=${created.filter((x) => x.status === "sent").length}`);

        const received = await catcher.waitFor(3, 12000);
        const createdEvents = received.filter((m) => {
            try {
                const p = JSON.parse(rawBody(m));
                return p && p.event === "created" && /^(CPU|RAM|DISK)_HIGH$/.test(p.alert && p.alert.type);
            } catch { return false; }
        });
        log("F6-06b", "Eventos created llegan al receptor publico", createdEvents.length >= 3,
            `recibidos_created=${createdEvents.length}`);

        await setThresholds(90, 90, 90);
        const resolved = await alertService.evaluateMetricAlerts();
        await notificationService.enqueueAlertEvents(resolved);
        await notificationService.dispatchPending();
        const rows2 = await outboxFor(hookId);
        const resolvedRows = rows2.filter((x) => x.event === "resolved" && x.status === "sent");
        log("F6-06c", "Eventos resolved tambien se envian", resolved.resolved >= 3 && resolvedRows.length >= 3,
            `resolved=${resolved.resolved} outbox_resolved_sent=${resolvedRows.length}`);
    }

    /* ---------- F6-07 URL publica que responde 500 -> reintentos y failed ---------- */
    let failingId = null;
    {
        const r = await A.request("POST", "/api/notification-channels", {
            type: "webhook", name: "E2E Webhook 500", config: { url: "https://httpbin.org/status/500", format: "generic" }
        });
        failingId = r.json && r.json.channel && r.json.channel.id;
        log("F6-07a", "Crear canal a URL publica inaccesible", r.status === 201 && Boolean(failingId),
            `HTTP ${r.status} id=${failingId}`);

        await A.request("PUT", `/api/notification-channels/${hookId}`, { enabled: false });

        await setThresholds(1, 1, 1);
        const resumen = await alertService.evaluateMetricAlerts();
        const encoladas = await notificationService.enqueueAlertEvents(resumen);
        let dispatch = await notificationService.dispatchPending();
        let rows = await outboxFor(failingId);
        const firstError = rows[0] && rows[0].last_error;

        for (let i = 0; i < 3; i++) {
            await pool.query("UPDATE notification_outbox SET next_attempt_at = now() - interval '1 minute' WHERE channel_id=$1 AND status='pending'", [failingId]);
            dispatch = await notificationService.dispatchPending();
        }
        rows = await outboxFor(failingId);
        const failed = rows.filter((x) => x.status === "failed");
        const attemptsOk = failed.length > 0 && failed.every((x) => x.attempts >= 3);
        log("F6-07b", "Reintentos con backoff y estado final failed",
            encoladas >= 3 && failed.length >= 3 && attemptsOk && Boolean(firstError),
            `encoladas=${encoladas} failed=${failed.length} attempts=${failed.map((x) => x.attempts).join(",")} error="${String(firstError).slice(0, 120)}"`);

        await A.request("PUT", `/api/notification-channels/${failingId}`, { enabled: false });
        await setThresholds(90, 90, 90);
        await alertService.evaluateMetricAlerts();
    }

    /* ---------- F6-10 aislamiento entre usuarios ---------- */
    {
        const B = new Client();
        const emailB = `e2e.iso.${stamp}@serverhub.test`;
        const reg = await B.request("POST", "/api/auth/register", {
            name: `E2E Isolation ${stamp}`, email: emailB, password: "E2eUser2026!"
        });
        let logged = false;
        if (reg.status === 201) {
            const l = await B.login(emailB, "E2eUser2026!");
            logged = l.status === 200;
        }
        let listOk = false, putStatus = 0, delStatus = 0, testStatus = 0;
        if (logged) {
            const list = await B.request("GET", "/api/notification-channels");
            listOk = list.status === 200 && Array.isArray(list.json.channels) && list.json.channels.length === 0;
            const put = await B.request("PUT", `/api/notification-channels/${hookId}`, { name: "hack" });
            putStatus = put.status;
            const del = await B.request("DELETE", `/api/notification-channels/${hookId}`);
            delStatus = del.status;
            const t = await B.request("POST", `/api/notification-channels/${hookId}/test`);
            testStatus = t.status;
        }
        log("F6-10", "Aislamiento de canales entre usuarios",
            logged && listOk && putStatus === 404 && delStatus === 404 && testStatus === 404,
            `registro=${reg.status} login=${logged} lista_vacia=${listOk} PUT=${putStatus} DELETE=${delStatus} TEST=${testStatus} usuarioB=${emailB}`);
        // El usuario B queda para la limpieza de F10.
        await pool.query("DELETE FROM users WHERE email=$1", [emailB]);
    }

    /* ---------- F6-09 borrar canal deja de recibir ---------- */
    {
        const beforeCount = (await pool.query("SELECT count(*)::int c FROM notification_outbox")).rows[0].c;
        const del = await A.request("DELETE", `/api/notification-channels/${hookId}`);
        const del2 = await A.request("DELETE", `/api/notification-channels/${failingId}`);
        await setThresholds(1, 1, 1);
        const resumen = await alertService.evaluateMetricAlerts();
        const encoladas = await notificationService.enqueueAlertEvents(resumen);
        const afterCount = (await pool.query("SELECT count(*)::int c FROM notification_outbox")).rows[0].c;
        await setThresholds(90, 90, 90);
        await alertService.evaluateMetricAlerts();
        log("F6-09", "Borrar canales detiene las notificaciones",
            del.status === 200 && del2.status === 200 && encoladas === 0 && afterCount === beforeCount,
            `DELETE=${del.status}/${del2.status} encoladas=${encoladas} outbox_antes=${beforeCount} despues=${afterCount}`);
        const list = await A.request("GET", "/api/notification-channels");
        log("F6-09b", "Listado final sin canales", list.status === 200 && list.json.channels.length === 0,
            `n=${list.json.channels.length}`);
    }

    catcher.close();
    await pool.end();
    const fail = results.filter((r) => !r.ok).length;
    console.log(`\nRESUMEN FASE 6 total=${results.length} fail=${fail}`);
    fs.writeFileSync(path.join(__dirname, "fase6-resultados.json"), JSON.stringify(results, null, 2));
})().catch(async (e) => {
    console.error("ERROR", e.stack || e.message);
    try { await pool.end(); } catch { }
    process.exit(1);
});
