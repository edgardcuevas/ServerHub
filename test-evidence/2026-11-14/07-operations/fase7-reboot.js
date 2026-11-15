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
function SSH(cmd, timeout = 20000) {
    try {
        return execFileSync("ssh", ["-i", "C:/Users/Usuario/.ssh/serverhub_vm", "-p", "2222", "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=NUL", "-o", "BatchMode=yes", "-o", `ConnectTimeout=8`, "edgard@127.0.0.1", cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout }).trim();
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

(async () => {
    const A = new Client();
    await A.login("vm.ubuntu.20261113231104@serverhub.test", "VmUbuntu2026!");
    const as = await A.request("POST", `/api/server/${S}/admin-session`, { password: "ServerHubAdmin2026!" });
    const adminToken = as.json.token;
    const H = { "x-admin-session": adminToken };

    // pre-reboot
    const preUptime = SSH("cat /proc/uptime | awk '{print $1}'");
    const preLastSeen = (await pool.query("SELECT last_seen FROM agents WHERE server_id=$1", [S])).rows[0].last_seen;
    console.log(`pre uptime=${preUptime} last_seen=${preLastSeen}`);

    // issue reboot
    const rr = await A.request("POST", `/api/server/${S}/system/reboot`, undefined, H);
    console.log(`reboot HTTP ${rr.status} cmd=${rr.json && rr.json.command && rr.json.command.id}`);
    const cmdId = rr.json && rr.json.command && rr.json.command.id;
    log("F7-14a", "Comando reboot creado", rr.status === 201 && cmdId, `http=${rr.status} cmd=${cmdId}`);

    // poll command completion
    let cmdFinal = null;
    for (let i = 0; i < 20; i++) {
        const r = await A.request("GET", `/api/server/${S}/commands/${cmdId}`, undefined, H);
        cmdFinal = r.json && r.json.command;
        if (cmdFinal && (cmdFinal.status === "COMPLETED" || cmdFinal.status === "FAILED")) break;
        await sleep(500);
    }
    log("F7-14b", "Comando reboot reporta COMPLETED", cmdFinal && cmdFinal.status === "COMPLETED", `status=${cmdFinal && cmdFinal.status} result=${JSON.stringify(cmdFinal && cmdFinal.result)}`);

    // wait for VM to go down
    console.log("Esperando caida de VM...");
    let down = false;
    for (let i = 0; i < 30; i++) {
        const r = SSH("echo ALIVE", 8000);
        if (r.includes("SSH_ERR") || !r.includes("ALIVE")) { down = true; break; }
        await sleep(2000);
    }
    console.log(`down=${down}`);

    // wait for VM to come back
    console.log("Esperando recuperacion de VM...");
    let up = false;
    for (let i = 0; i < 60; i++) {
        const r = SSH("echo ALIVE", 8000);
        if (r.includes("ALIVE")) { up = true; break; }
        await sleep(3000);
    }
    log("F7-14c", "VM reinicia y SSH vuelve", up, `up=${up}`);

    // wait for agent heartbeat after reboot
    let agentBack = false;
    const rebootTime = new Date();
    for (let i = 0; i < 60; i++) {
        const row = (await pool.query("SELECT last_seen FROM agents WHERE server_id=$1", [S])).rows[0];
        if (row && row.last_seen && new Date(row.last_seen) > new Date(preLastSeen)) { agentBack = true; break; }
        await sleep(3000);
    }
    const postLastSeen = (await pool.query("SELECT last_seen FROM agents WHERE server_id=$1", [S])).rows[0].last_seen;
    log("F7-14d", "Agente vuelve solo tras reboot", agentBack, `last_seen=${postLastSeen}`);

    // uptime reset
    const postUptime = SSH("cat /proc/uptime | awk '{print $1}'");
    const reset = Number(postUptime) < Number(preUptime) || Number(postUptime) < 600;
    log("F7-14e", "Uptime reiniciado", reset, `pre=${preUptime} post=${postUptime}`);

    await pool.end();
    const fail = results.filter((r) => !r.ok).length;
    console.log(`\nRESUMEN F7-14 total=${results.length} fail=${fail}`);
    fs.writeFileSync(path.join(__dirname, "fase7-reboot-resultados.json"), JSON.stringify(results, null, 2));
})().catch(async (e) => {
    console.error("ERROR", e.stack || e.message);
    try { await pool.end(); } catch { }
    process.exit(1);
});
