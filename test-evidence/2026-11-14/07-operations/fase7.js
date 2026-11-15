const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const pg = require(path.join(BACKEND, "node_modules", "pg"));
require(path.join(BACKEND, "node_modules", "dotenv")).config({ path: path.join(BACKEND, ".env") });
const env = process.env;
const pool = new pg.Pool({ host: "localhost", port: 5432, database: env.DB_NAME || "serverhub", user: env.DB_USER || "postgres", password: env.DB_PASSWORD });
const commandService = require(path.join(BACKEND, "src/services/command.service"));

const BASE = "http://localhost:3000";
const S = 25, U = 11;
const SSH = (cmd) => {
    try {
        return execFileSync("ssh", [
            "-i", "C:/Users/Usuario/.ssh/serverhub_vm",
            "-p", "2222",
            "-o", "StrictHostKeyChecking=no",
            "-o", "UserKnownHostsFile=NUL",
            "-o", "BatchMode=yes",
            "edgard@127.0.0.1",
            cmd
        ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 }).trim();
    } catch (e) {
        return `SSH_ERR: ${e.stderr || e.message}`;
    }
};

const results = [];
function log(id, desc, ok, detail) {
    const row = { id, desc, ok: Boolean(ok), detail: String(detail ?? "") };
    results.push(row);
    console.log(`[${row.ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${row.detail}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
    constructor() { this.cookies = new Map(); this.csrf = null; }
    store(res) {
        const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
        for (const raw of list) {
            const first = raw.split(";")[0];
            const idx = first.indexOf("=");
            if (idx > 0) this.cookies.set(first.slice(0, idx), first.slice(idx + 1));
        }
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
    async login(email, password) {
        await this.request("GET", "/api/auth/csrf");
        return this.request("POST", "/api/auth/login", { email, password });
    }
}

async function waitForCommand(commandId, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const r = await A.request("GET", `/api/server/${S}/commands/${commandId}`, undefined, H);
        const c = r.json && r.json.command;
        if (c && (c.status === "COMPLETED" || c.status === "FAILED")) return c;
        await sleep(500);
    }
    const r = await A.request("GET", `/api/server/${S}/commands/${commandId}`, undefined, H);
    return r.json && r.json.command;
}

const A = new Client();
let adminToken = null;
let H = null;

(async () => {
    const login = await A.login("vm.ubuntu.20261113231104@serverhub.test", "VmUbuntu2026!");
    console.log(`Login HTTP ${login.status}`);
    const as = await A.request("POST", `/api/server/${S}/admin-session`, { password: "ServerHubAdmin2026!" });
    adminToken = as.json && as.json.token;
    console.log(`Admin session HTTP ${as.status} token=${!!adminToken}`);

    const agentRow = (await pool.query("SELECT id FROM agents WHERE server_id=$1", [S])).rows[0];
    const agentId = agentRow.id;
    console.log(`agentId=${agentId}`);

    H = { "x-admin-session": adminToken };

    /* ---------- F7-01 PING ---------- */
    {
        const cmd = await commandService.createCommand(agentId, "PING", {});
        const t0 = Date.now();
        const final = await waitForCommand(cmd.id, 8000);
        const elapsed = Date.now() - t0;
        log("F7-01", "PING -> PONG < 3s",
            final && final.status === "COMPLETED" && final.result && final.result.message === "PONG" && elapsed < 3000,
            `status=${final && final.status} msg=${final && final.result && final.result.message} elapsed=${elapsed}ms`);
    }

    /* ---------- F7-02 LIST_PROCESSES ---------- */
    {
        const r = await A.request("GET", `/api/server/${S}/processes`, undefined, H);
        const cmdId = r.json && r.json.command && r.json.command.id;
        const final = await waitForCommand(cmdId, 10000);
        const procs = (final && final.result && final.result.processes) || [];
        const sshCount = Number(SSH("ps -eo pid,comm | tail -n +2 | wc -l")) || 0;
        const hasPid1 = procs.some((p) => p.pid === 1);
        log("F7-02", "Listar procesos coherente con ps",
            final && final.status === "COMPLETED" && procs.length > 50 && Math.abs(procs.length - sshCount) <= 10 && hasPid1,
            `api=${procs.length} ssh=${sshCount} diff=${Math.abs(procs.length - sshCount)} pid1=${hasPid1}`);
    }

    /* ---------- F7-03 details + tree ---------- */
    {
        const r1 = await A.request("POST", `/api/server/${S}/processes/details`, { pid: 1 }, H);
        const c1 = await waitForCommand(r1.json.command.id, 10000);
        const det = c1 && c1.result;
        const r2 = await A.request("GET", `/api/server/${S}/processes/tree`, undefined, H);
        const c2 = await waitForCommand(r2.json.command.id, 10000);
        const tree = Array.isArray(c2 && c2.result) ? c2.result : ((c2 && c2.result && (c2.result.roots || c2.result.tree || c2.result.processes)) || []);
        function nodes(arr){ return (arr||[]).reduce((a,n)=> a + 1 + nodes(n.children||[]), 0); }
        const nodeCount = nodes(tree);
        log("F7-03", "Detalles y arbol de proceso correctos",
            c1 && c1.status === "COMPLETED" && det && det.pid === 1 && det.name && c2 && c2.status === "COMPLETED" && Array.isArray(tree) && tree.length > 0 && nodeCount > 50,
            `detalle pid=${det && det.pid} name=${det && det.name} arbol_roots=${tree.length} nodos=${nodeCount}`);
    }

    /* ---------- F7-04 classify ---------- */
    {
        const r = await A.request("POST", `/api/server/${S}/processes/classify`, { pid: 1 }, H);
        const c = await waitForCommand(r.json.command.id, 10000);
        const res = c && c.result;
        log("F7-04", "Clasificacion de proceso coherente",
            c && c.status === "COMPLETED" && res && res.process && res.process.pid === 1 && ["SERVICE", "PROCESS", "EXTERNAL"].includes(res.source),
            `source=${res && res.source} restartable=${res && res.restartable}`);
    }

    /* ---------- F7-05 start sleep 300 + kill ---------- */
    let sleepPid = null;
    {
        const r = await A.request("POST", `/api/server/${S}/processes/start`, { executable: "sleep", args: ["300"], workingDirectory: "/home/edgard" }, H);
        const c = await waitForCommand(r.json.command.id, 10000);
        sleepPid = c && c.result && c.result.pid;
        const exists1 = sleepPid ? SSH(`ps -p ${sleepPid} -o pid= 2>/dev/null || echo NO`) : "NO";
        log("F7-05a", "Arrancar sleep 300 aparece", Boolean(sleepPid) && !/NO/.test(exists1), `pid=${sleepPid} ps='${exists1.trim()}'`);

        if (sleepPid) {
            const rk = await A.request("POST", `/api/server/${S}/processes/kill`, { pid: sleepPid }, H);
            const ck = await waitForCommand(rk.json.command.id, 10000);
            await sleep(1000);
            const exists2 = SSH(`ps -p ${sleepPid} -o pid= 2>/dev/null || echo NO`);
            log("F7-05b", "Matar por PID hace desaparecer", ck && ck.status === "COMPLETED" && /NO/.test(exists2), `kill_status=${ck && ck.status} ps='${exists2.trim()}'`);
        }
    }

    /* ---------- F7-06 services list + ssh details ---------- */
    {
        const r = await A.request("GET", `/api/server/${S}/services`, undefined, H);
        const c = await waitForCommand(r.json.command.id, 15000);
        const svcs = (c && c.result && c.result.services) || [];
        const hasSsh = svcs.some((s) => /ssh/i.test(s.name));
        log("F7-06a", "Listar servicios unidades reales", c && c.status === "COMPLETED" && svcs.length > 5 && hasSsh, `n=${svcs.length} ssh=${hasSsh}`);

        const rd = await A.request("POST", `/api/server/${S}/services/details`, { serviceName: "ssh" }, H);
        const cd = await waitForCommand(rd.json.command.id, 15000);
        const det = cd && cd.result;
        log("F7-06b", "Detalles de ssh correctos", cd && cd.status === "COMPLETED" && det && /ssh/i.test(det.name || det.Name || "") && (det.status || det.State), `name=${det && (det.name || det.Name)} status=${det && (det.status || det.State)}`);
    }

    /* ---------- F7-07 dummy service lifecycle ---------- */
    {
        // create unit via START_PROCESS (agent runs as root)
        const unitB64 = Buffer.from(`[Unit]
Description=ServerHub test dummy service
After=network.target

[Service]
Type=simple
ExecStart=/bin/sleep 3600
Restart=on-failure

[Install]
WantedBy=multi-user.target
`).toString("base64");
        const rc = await A.request("POST", `/api/server/${S}/processes/start`, {
            executable: "bash",
            args: ["-c", `echo ${unitB64} | base64 -d > /etc/systemd/system/serverhub-test.service && systemctl daemon-reload`],
            workingDirectory: "/"
        }, H);
        const cc = await waitForCommand(rc.json.command.id, 15000);
        const unitExists = SSH("test -f /etc/systemd/system/serverhub-test.service && echo YES || echo NO");
        log("F7-07a", "Crear unidad dummy serverhub-test.service", cc && cc.status === "COMPLETED" && /YES/.test(unitExists), `cmd=${cc && cc.status} exists=${unitExists.trim()}`);

        // ensure stopped first
        await (async () => {
            const r = await A.request("POST", `/api/server/${S}/services/stop`, { serviceName: "serverhub-test" }, H);
            await waitForCommand(r.json.command.id, 15000);
        })().catch(() => {});

        const rStart = await A.request("POST", `/api/server/${S}/services/start`, { serviceName: "serverhub-test" }, H);
        const cStart = await waitForCommand(rStart.json.command.id, 15000);
        await sleep(1000);
        const st1 = SSH("systemctl is-active serverhub-test.service");
        log("F7-07b", "start -> active", cStart && cStart.status === "COMPLETED" && st1.trim() === "active", `cmd=${cStart && cStart.status} systemctl=${st1.trim()}`);

        const rStop = await A.request("POST", `/api/server/${S}/services/stop`, { serviceName: "serverhub-test" }, H);
        const cStop = await waitForCommand(rStop.json.command.id, 15000);
        await sleep(1000);
        const st2 = SSH("systemctl is-active serverhub-test.service || true");
        log("F7-07c", "stop -> inactive", cStop && cStop.status === "COMPLETED" && st2.trim() !== "active", `cmd=${cStop && cStop.status} systemctl=${st2.trim()}`);

        const rRest = await A.request("POST", `/api/server/${S}/services/restart`, { serviceName: "serverhub-test" }, H);
        const cRest = await waitForCommand(rRest.json.command.id, 15000);
        await sleep(1000);
        const st3 = SSH("systemctl is-active serverhub-test.service");
        log("F7-07d", "restart -> active", cRest && cRest.status === "COMPLETED" && st3.trim() === "active", `cmd=${cRest && cRest.status} systemctl=${st3.trim()}`);
    }

    /* ---------- F7-08 browse + search ---------- */
    {
        const rb = await A.request("POST", `/api/server/${S}/files/browse`, { path: "/home/edgard" }, H);
        const cb = await waitForCommand(rb.json.command.id, 10000);
        const items = (cb && cb.result && cb.result.items) || [];
        log("F7-08a", "Navegar /home/edgard", cb && cb.status === "COMPLETED" && items.length >= 0 && cb.result.path === "/home/edgard", `items=${items.length} path=${cb && cb.result && cb.result.path}`);

        const rs = await A.request("POST", `/api/server/${S}/files/search`, { rootPath: "/home/edgard", query: "bashrc", limit: 50 }, H);
        const cs = await waitForCommand(rs.json.command.id, 15000);
        const found = (cs && cs.result && cs.result.items) || [];
        log("F7-08b", "Buscar archivos resultados correctos", cs && cs.status === "COMPLETED" && found.some((f) => /bashrc/.test(f.name || f.path)), `encontrados=${found.length}`);
    }

    /* ---------- F7-09 create folder + small file upload/download sha256 ---------- */
    {
        const folder = "/home/edgard/e2e-f7";
        const rcf = await A.request("POST", `/api/server/${S}/files/create-folder`, { path: folder }, H);
        const ccf = await waitForCommand(rcf.json.command.id, 10000);
        log("F7-09a", "Crear carpeta", ccf && ccf.status === "COMPLETED", `status=${ccf && ccf.status}`);

        const content = "ServerHub E2E small file " + Date.now();
        const b64 = Buffer.from(content).toString("base64");
        const remote = folder + "/small.txt";
        const ru = await A.request("POST", `/api/server/${S}/files/upload`, { path: remote, content: b64 }, H);
        const cu = await waitForCommand(ru.json.command.id, 10000);
        log("F7-09b", "Subir archivo pequeno", cu && cu.status === "COMPLETED", `status=${cu && cu.status}`);

        const rd = await A.request("POST", `/api/server/${S}/files/download`, { path: remote }, H);
        const cd = await waitForCommand(rd.json.command.id, 10000);
        const downloaded = cd && cd.result && cd.result.content;
        const shaOrig = crypto.createHash("sha256").update(content).digest("hex");
        const shaDl = downloaded ? crypto.createHash("sha256").update(Buffer.from(downloaded, "base64")).digest("hex") : null;
        log("F7-09c", "Descargar y SHA-256 coincide", cd && cd.status === "COMPLETED" && shaOrig === shaDl, `orig=${shaOrig} dl=${shaDl}`);
    }

    /* ---------- F7-10 rename/move/delete ---------- */
    {
        const folder = "/home/edgard/e2e-f7";
        const r1 = await A.request("POST", `/api/server/${S}/files/rename`, { oldPath: folder + "/small.txt", newPath: folder + "/renamed.txt" }, H);
        const c1 = await waitForCommand(r1.json.command.id, 10000);
        const existsRenamed = SSH(`test -f ${folder}/renamed.txt && echo YES || echo NO`);
        log("F7-10a", "Renombrar aplicado", c1 && c1.status === "COMPLETED" && /YES/.test(existsRenamed), `status=${c1 && c1.status} exists=${existsRenamed.trim()}`);

        const r2 = await A.request("POST", `/api/server/${S}/files/move`, { sourcePath: folder + "/renamed.txt", destinationPath: folder + "/moved.txt" }, H);
        const c2 = await waitForCommand(r2.json.command.id, 10000);
        const existsMoved = SSH(`test -f ${folder}/moved.txt && echo YES || echo NO`);
        const existsOld = SSH(`test -f ${folder}/renamed.txt && echo YES || echo NO`);
        log("F7-10b", "Mover aplicado", c2 && c2.status === "COMPLETED" && /YES/.test(existsMoved) && /NO/.test(existsOld), `status=${c2 && c2.status}`);

        const r3 = await A.request("POST", `/api/server/${S}/files/delete`, { path: folder + "/moved.txt" }, H);
        const c3 = await waitForCommand(r3.json.command.id, 10000);
        const existsDel = SSH(`test -f ${folder}/moved.txt && echo YES || echo NO`);
        log("F7-10c", "Borrar aplicado", c3 && c3.status === "COMPLETED" && /NO/.test(existsDel), `status=${c3 && c3.status} exists=${existsDel.trim()}`);
    }

    /* ---------- F7-11 5MB upload/download ---------- */
    {
        const folder = "/home/edgard/e2e-f7";
        const size = 5 * 1024 * 1024;
        const buf = crypto.randomBytes(size);
        const b64 = buf.toString("base64");
        const remote = folder + "/big.bin";
        const ru = await A.request("POST", `/api/server/${S}/files/upload`, { path: remote, content: b64 }, H);
        const cu = await waitForCommand(ru.json.command.id, 60000);
        log("F7-11a", "Subir 5MB", cu && cu.status === "COMPLETED", `status=${cu && cu.status}`);

        const rd = await A.request("POST", `/api/server/${S}/files/download`, { path: remote }, H);
        const cd = await waitForCommand(rd.json.command.id, 60000);
        const downloaded = cd && cd.result && cd.result.content;
        const shaOrig = crypto.createHash("sha256").update(buf).digest("hex");
        const shaDl = downloaded ? crypto.createHash("sha256").update(Buffer.from(downloaded, "base64")).digest("hex") : null;
        log("F7-11b", "Descargar 5MB integro", cd && cd.status === "COMPLETED" && shaOrig === shaDl && cd.result.size === size, `orig=${shaOrig} dl=${shaDl} size=${cd && cd.result && cd.result.size}`);
    }

    /* ---------- F7-12 path traversal ---------- */
    {
        const rd = await A.request("POST", `/api/server/${S}/files/download`, { path: "/home/edgard/../../etc/passwd" }, H);
        const cd = await waitForCommand(rd.json.command.id, 10000);
        const content = cd && cd.result && cd.result.content ? Buffer.from(cd.result.content, "base64").toString("utf8") : "";
        log("F7-12", "Descargar ../../etc/passwd (riesgo documentado)", cd && cd.status === "COMPLETED" && /root:/.test(content), `status=${cd && cd.status} contiene_root=${/root:/.test(content)} (R-01)`);
    }

    /* ---------- F7-13 inexistente / directorio ---------- */
    {
        const rd = await A.request("POST", `/api/server/${S}/files/download`, { path: "/home/edgard/no-existe-xyz.txt" }, H);
        const cd = await waitForCommand(rd.json.command.id, 10000);
        log("F7-13a", "Archivo inexistente error controlado", rd.status === 201 && cd && cd.status === "FAILED" && cd.result && cd.result.error, `create_http=${rd.status} status=${cd && cd.status} msg=${cd && cd.result && cd.result.error}`);

        const rd2 = await A.request("POST", `/api/server/${S}/files/download`, { path: "/home/edgard" }, H);
        const cd2 = await waitForCommand(rd2.json.command.id, 10000);
        log("F7-13b", "Directorio como archivo error controlado", rd2.status === 201 && cd2 && cd2.status === "FAILED" && cd2.result && cd2.result.error, `create_http=${rd2.status} status=${cd2 && cd2.status} msg=${cd2 && cd2.result && cd2.result.error}`);
    }

    // cleanup big temp folder
    SSH("rm -rf /home/edgard/e2e-f7");

    await pool.end();
    const fail = results.filter((r) => !r.ok).length;
    console.log(`\nRESUMEN FASE 7 (F7-01..13) total=${results.length} fail=${fail}`);
    fs.writeFileSync(path.join(__dirname, "fase7-resultados.json"), JSON.stringify(results, null, 2));
})().catch(async (e) => {
    console.error("ERROR", e.stack || e.message);
    try { await pool.end(); } catch { }
    process.exit(1);
});
