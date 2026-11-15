require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const fs = require("fs");
const pg = require(path.join(BACKEND, "node_modules/pg"));
const env = process.env;
const pool = new pg.Pool({ host: "localhost", port: 5432, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD });
const { execFileSync } = require("child_process");
const BASE = "http://localhost:3000";
const S = 25;
const results = [];
function log(id, desc, ok, detail) { results.push({ id, desc, ok: Boolean(ok), detail: String(detail ?? "") }); console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${detail}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function SSH(cmd, timeout = 30000) {
    try {
        return execFileSync("ssh", ["-i", "C:/Users/Usuario/.ssh/serverhub_vm", "-p", "2222", "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=NUL", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "edgard@127.0.0.1", cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout }).trim();
    } catch (e) {
        return `SSH_ERR: ${(e.stderr || e.message || "").toString().trim()}`;
    }
}

class Client {
    constructor() { this.cookies = new Map(); this.csrf = null; }
    store(res) {
        const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
        for (const raw of list) { const first = raw.split(";")[0]; const idx = first.indexOf("="); if (idx > 0) this.cookies.set(first.slice(0, idx), first.slice(idx + 1)); }
        if (this.cookies.has("sh_csrf")) this.csrf = this.cookies.get("sh_csrf");
    }
    cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
    async request(method, path, body, extraHeaders = {}) {
        const headers = { ...extraHeaders };
        if (this.cookieHeader()) headers.Cookie = this.cookieHeader();
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (!["GET", "HEAD", "OPTIONS"].includes(method) && this.csrf) headers["X-CSRF-Token"] = this.csrf;
        const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
        this.store(res);
        const text = await res.text();
        let json = null; try { json = JSON.parse(text); } catch { }
        return { status: res.status, json, text };
    }
    async login(email, password) { await this.request("GET", "/api/auth/csrf"); return this.request("POST", "/api/auth/login", { email, password }); }
}

async function waitForCommand(commandId, timeoutMs = 30000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const r = await A.request("GET", `/api/server/${S}/commands/${commandId}`, undefined, H);
        const c = r.json && r.json.command;
        if (c && (c.status === "COMPLETED" || c.status === "FAILED")) return c;
        await sleep(1000);
    }
    const r = await A.request("GET", `/api/server/${S}/commands/${commandId}`, undefined, H);
    return r.json && r.json.command;
}

const A = new Client();
let H = null;

(async () => {
    await A.login("vm.ubuntu.20261113231104@serverhub.test", "VmUbuntu2026!");
    const as = await A.request("POST", `/api/server/${S}/admin-session`, { password: "ServerHubAdmin2026!" });
    H = { "x-admin-session": as.json.token };

    // create disposable server
    const rs = await A.request("POST", "/api/server", { name: "F7-17 disposable", description: "agente desechable para prueba de baja", adminPassword: "DispAdmin2026!" });
    const dispId = rs.json && rs.json.server && rs.json.server.id;
    log("F7-17a", "Crear servidor desechable", rs.status === 201 && dispId, `http=${rs.status} id=${dispId}`);
    if (!dispId) throw new Error("no server");

    // registration key
    const rk = await A.request("POST", "/api/registration-keys", { serverId: dispId });
    const key = rk.json && rk.json.key && rk.json.key.registration_key;
    log("F7-17b", "Crear clave de registro desechable", rk.status === 201 && key, `http=${rk.status} key=${key}`);
    if (!key) throw new Error("no key");

    // copy agent
    const rc = await A.request("POST", `/api/server/${S}/processes/start`, {
        executable: "bash",
        args: ["-c", "rm -rf /tmp/serverhub-agent-disposable && cp -r /opt/serverhub-agent /tmp/serverhub-agent-disposable && rm -f /tmp/serverhub-agent-disposable/src/runtime/serverhub-agent.lock && chown -R edgard:edgard /tmp/serverhub-agent-disposable && chmod -R a+rX /tmp/serverhub-agent-disposable"],
        workingDirectory: "/"
    }, H);
    const cc = await waitForCommand(rc.json.command.id, 30000);
    log("F7-17c", "Copiar agente desechable", cc && cc.status === "COMPLETED", `status=${cc && cc.status}`);

    // start disposable agent
    const startCmd = `SERVERHUB_CREDENTIALS_PATH=/tmp/serverhub-agent-disposable-creds.json nohup node /tmp/serverhub-agent-disposable/src/index.js ${key} >/tmp/serverhub-agent-disposable.log 2>&1 & echo $!`;
    const rs2 = await A.request("POST", `/api/server/${S}/processes/start`, {
        executable: "bash",
        args: ["-c", startCmd],
        workingDirectory: "/tmp/serverhub-agent-disposable"
    }, H);
    const cs2 = await waitForCommand(rs2.json.command.id, 30000);
    log("F7-17d", "Arrancar agente desechable", cs2 && cs2.status === "COMPLETED", `status=${cs2 && cs2.status} pid=${cs2 && cs2.result && cs2.result.pid}`);

    // wait for registration
    let newAgent = null;
    for (let i = 0; i < 60; i++) {
        const r = await pool.query("SELECT id, server_id, last_seen FROM agents WHERE server_id=$1", [dispId]);
        if (r.rows.length > 0) { newAgent = r.rows[0]; break; }
        await sleep(2000);
    }
    log("F7-17e", "Agente desechable se registra", !!newAgent, `agent=${newAgent && newAgent.id} last_seen=${newAgent && newAgent.last_seen}`);
    if (!newAgent) {
        console.log("LOG:", SSH("cat /tmp/serverhub-agent-disposable.log 2>/dev/null | tail -20"));
    }

    // delete server (should trigger orphan/decommission)
    const rd = await A.request("DELETE", `/api/server/${dispId}`);
    log("F7-17f", "Borrar servidor desechable", rd.status === 200, `http=${rd.status} body=${rd.text.slice(0,200)}`);

    // wait for decommission
    let decommissioned = false;
    for (let i = 0; i < 60; i++) {
        const proc = SSH("ps -ef | grep 'serverhub-agent-disposable/src/index.js' | grep -v grep || echo NO_PROC");
        const creds = SSH("stat -c '%s' /tmp/serverhub-agent-disposable-creds.json 2>/dev/null || echo 0");
        if (proc.includes("NO_PROC") && Number(creds) <= 60) { decommissioned = true; break; }
        await sleep(3000);
    }
    const finalProc = SSH("ps -ef | grep 'serverhub-agent-disposable/src/index.js' | grep -v grep || echo NO_PROC");
    const finalCreds = SSH("stat -c '%s' /tmp/serverhub-agent-disposable-creds.json 2>/dev/null || echo 0");
    log("F7-17g", "Agente queda huerfano y se da de baja", decommissioned, `proc=${finalProc.trim().slice(0,80)} creds_size=${finalCreds.trim()}`);

    // cleanup
    SSH("pkill -f 'serverhub-agent-disposable/src/index.js' 2>/dev/null; rm -f /tmp/serverhub-agent-disposable-creds.json; rm -rf /tmp/serverhub-agent-disposable /tmp/serverhub-agent-disposable.log");
    // ensure server row gone (cascade)
    const check = await pool.query("SELECT count(*)::int c FROM servers WHERE id=$1", [dispId]);
    log("F7-17h", "Limpieza y servidor eliminado", check.rows[0].c === 0, `servers_remaining=${check.rows[0].c}`);

    await pool.end();
    const fail = results.filter((r) => !r.ok).length;
    console.log(`\nRESUMEN F7-17 total=${results.length} fail=${fail}`);
    fs.writeFileSync(path.join(__dirname, "fase7-orphan-resultados.json"), JSON.stringify(results, null, 2));
})().catch(async (e) => {
    console.error("ERROR", e.stack || e.message);
    try { await pool.end(); } catch { }
    process.exit(1);
});
