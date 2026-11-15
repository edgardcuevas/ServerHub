require("C:/Users/Usuario/Desktop/ServerHub/backend/node_modules/dotenv").config({ path: "C:/Users/Usuario/Desktop/ServerHub/backend/.env" });
const path = require("path");
const BACKEND = "C:/Users/Usuario/Desktop/ServerHub/backend";
const fs = require("fs");
const BASE = "http://localhost:3000";
const S = 25;
const results = [];
function log(id, desc, ok, detail) { results.push({ id, desc, ok: Boolean(ok), detail: String(detail ?? "") }); console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${desc} -> ${detail}`); }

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
    const H = { "x-admin-session": as.json.token };

    const st = await A.request("GET", `/api/server/${S}/agent/update`, undefined, H);
    console.log("state", JSON.stringify(st.json));
    log("F7-15", "Estado de actualizacion canUpdate=false (1.0.1)", st.status === 200 && st.json.canUpdate === false && st.json.currentVersion === "1.0.1" && st.json.availableVersion === "1.0.1", `http=${st.status} current=${st.json.currentVersion} available=${st.json.availableVersion} canUpdate=${st.json.canUpdate}`);

    const ru = await A.request("POST", `/api/server/${S}/agent/update`, { version: "9.9.9" }, H);
    log("F7-16", "Solicitar version inexistente -> 404 claro", ru.status === 404 && /publicada/i.test((ru.json && ru.json.message) || ""), `http=${ru.status} msg=${ru.json && ru.json.message}`);

    // no db handle
    const fail = results.filter((r) => !r.ok).length;
    console.log(`\nRESUMEN F7-15/16 total=${results.length} fail=${fail}`);
    fs.writeFileSync(path.join(__dirname, "fase7-update-resultados.json"), JSON.stringify(results, null, 2));
})().catch(async (e) => { console.error("ERROR", e.stack || e.message); process.exit(1); });
