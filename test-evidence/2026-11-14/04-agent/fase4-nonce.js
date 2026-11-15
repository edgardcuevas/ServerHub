const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pg = require(path.join(BACKEND, "node_modules", "pg"));
const env = {};
for (const line of fs.readFileSync(path.join(BACKEND, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim();
}
const pool = new pg.Pool({ host: "localhost", port: 5432, database: env.DB_NAME || "serverhub", user: env.DB_USER || "postgres", password: env.DB_PASSWORD });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
    const q = await pool.query("SELECT agent_token, agent_secret FROM agents WHERE id=21");
    const token = q.rows[0].agent_token, secret = q.rows[0].agent_secret;
    const p = "/api/agent/heartbeat";
    const send = (ts, n) => {
        const sig = crypto.createHmac("sha256", secret).update(["POST", p, String(ts), String(n)].join("\n")).digest("hex");
        return fetch("http://localhost:3000" + p, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Agent-Token": token, "X-Agent-Signature": sig },
            body: JSON.stringify({ timestamp: ts, nonce: n })
        }).then(async r => ({ status: r.status, body: await r.text() }));
    };
    for (let i = 1; i <= 6; i++) {
        const ts = Date.now(), n = crypto.randomBytes(16).toString("hex");
        const a = await send(ts, n);
        console.log(`intento ${i}: primero=${a.status}`);
        if (a.status === 200) {
            const b = await send(ts, n);
            console.log(`[${b.status === 401 ? "PASS" : "FAIL"}] F4-06a valido=200 / F4-06b nonce repetido=${b.status} (${b.body})`);
            break;
        }
        await sleep(6500);
    }
    await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
