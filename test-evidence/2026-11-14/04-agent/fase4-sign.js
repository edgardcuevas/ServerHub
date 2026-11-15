/**
 * Pruebas de firma HMAC del agente (Fase 4).
 * Usa el token/secreto reales del agente 21 (BD serverhub).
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

const BASE = "http://localhost:3000";
const AGENT_ID = 21;
const heartbeatPath = "/api/agent/heartbeat";

const pool = new pg.Pool({
    host: env.DB_HOST || "localhost",
    port: Number(env.DB_PORT || 5432),
    database: env.DB_NAME || "serverhub",
    user: env.DB_USER || "postgres",
    password: env.DB_PASSWORD
});

let token, secret;
function nonce() { return crypto.randomBytes(16).toString("hex"); }
function sign(method, p, ts, n, s) {
    return crypto.createHmac("sha256", s).update([method, p, String(ts), String(n)].join("\n")).digest("hex");
}
async function post(body, { sig, path: p = heartbeatPath, method = "POST" } = {}) {
    const headers = { "Content-Type": "application/json", "X-Agent-Token": token };
    if (sig !== null) headers["X-Agent-Signature"] = sig || sign(method, p, body.timestamp, body.nonce, secret);
    const res = await fetch(BASE + p, { method, headers, body: JSON.stringify(body) });
    let json = null;
    try { json = await res.json(); } catch { }
    return { status: res.status, json };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function report(id, desc, expected, got) {
    const ok = Array.isArray(expected) ? expected.includes(got) : got === expected;
    console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${got} (esperado ${expected})`);
    return ok;
}

(async () => {
    const q = await pool.query("SELECT agent_token, agent_secret FROM agents WHERE id=$1", [AGENT_ID]);
    token = q.rows[0].agent_token;
    secret = q.rows[0].agent_secret;

    // F4-05 firma manipulada
    {
        const ts = Date.now(), n = nonce();
        let sig = sign("POST", heartbeatPath, ts, n, secret);
        sig = sig.slice(0, -1) + (sig.endsWith("a") ? "b" : "a");
        const r = await post({ timestamp: ts, nonce: n }, { sig });
        report("F4-05", "Firma HMAC manipulada", 401, r.status);
    }
    await sleep(6000);

    // F4-06 nonce repetido
    {
        const ts = Date.now(), n = nonce();
        const sig = sign("POST", heartbeatPath, ts, n, secret);
        const a = await post({ timestamp: ts, nonce: n }, { sig });
        const b = await post({ timestamp: ts, nonce: n }, { sig });
        report("F4-06a", "Heartbeat valido (base nonce)", 200, a.status);
        report("F4-06b", "Nonce repetido", 401, b.status);
    }
    await sleep(6000);

    // F4-07 timestamp viejo
    {
        const ts = Date.now() - 120000, n = nonce();
        const r = await post({ timestamp: ts, nonce: n }, { sig: sign("POST", heartbeatPath, ts, n, secret) });
        report("F4-07", "Timestamp viejo (2 min)", 401, r.status);
    }
    await sleep(6000);

    // F4-08 rafaga -> 429 en la segunda
    {
        const ts1 = Date.now(), n1 = nonce();
        const a = await post({ timestamp: ts1, nonce: n1 }, { sig: sign("POST", heartbeatPath, ts1, n1, secret) });
        const ts2 = Date.now(), n2 = nonce();
        const b = await post({ timestamp: ts2, nonce: n2 }, { sig: sign("POST", heartbeatPath, ts2, n2, secret) });
        report("F4-08a", "Primer heartbeat de la rafaga", [200, 429], a.status);
        report("F4-08b", "Segundo heartbeat en <5s", 429, b.status);
    }

    await pool.end();
})().catch(e => { console.error("ERROR", e.message); process.exit(1); });
