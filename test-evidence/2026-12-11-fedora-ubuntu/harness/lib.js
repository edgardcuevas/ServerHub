/*
 * Utilidades comunes de la campana de pruebas reales (Fedora/Ubuntu).
 * Solo laboratorio: no forma parte del codigo de ServerHub.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Client } = require("ssh2");

const BASE = process.env.SH_BASE || "http://localhost:3000";

/** Lee state-<label>.json tolerando BOM de PowerShell. */
function readState(label) {
    const file = path.join(__dirname, `state-${label}.json`);
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(text);
}

class Api {
    constructor(base = BASE) {
        this.base = base;
        this.cookies = new Map();
        this.csrf = null;
        this.adminToken = null;
    }

    cookieHeader() {
        return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    }

    absorb(res) {
        const list = typeof res.headers.getSetCookie === "function"
            ? res.headers.getSetCookie()
            : [];
        for (const raw of list) {
            const [pair] = raw.split(";");
            const idx = pair.indexOf("=");
            if (idx > 0) {
                this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
            }
        }
    }

    async req(method, path, body, extraHeaders = {}) {
        const headers = { ...extraHeaders };
        const cookie = this.cookieHeader();
        if (cookie) headers.Cookie = cookie;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (this.csrf && method !== "GET" && method !== "HEAD") {
            headers["X-CSRF-Token"] = this.csrf;
        }
        const enviar = () => fetch(this.base + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            // Sin limite, una conexion keep-alive medio muerta deja al harness
            // esperando para siempre (visto en la campana real).
            signal: AbortSignal.timeout(90000)
        });
        let res;
        try {
            res = await enviar();
        } catch (error) {
            if (method !== "GET") throw error;
            await sleep(1500);
            res = await enviar();
        }
        this.absorb(res);
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* no json */ }
        return { status: res.status, json, text };
    }

    async csrfToken() {
        const r = await this.req("GET", "/api/auth/csrf");
        this.csrf = r.json?.csrfToken || this.cookies.get("sh_csrf");
        return this.csrf;
    }

    async login(email, password) {
        await this.csrfToken();
        const r = await this.req("POST", "/api/auth/login", { email, password });
        if (r.json?.csrfToken) this.csrf = r.json.csrfToken;
        else this.csrf = this.cookies.get("sh_csrf") || this.csrf;
        return r;
    }

    async register(name, email, password) {
        await this.csrfToken();
        return this.req("POST", "/api/auth/register", { name, email, password });
    }

    async adminSession(serverId, password) {
        const r = await this.req("POST", `/api/server/${serverId}/admin-session`, { password });
        if (r.status === 200 && r.json?.token) {
            this.adminToken = r.json.token;
            this.adminPassword = password;
            this.adminServerId = serverId;
        }
        return r;
    }

    async admin(method, path, body) {
        const headers = { "X-Admin-Session": this.adminToken };
        const first = await this.req(method, path, body, headers);
        // La sesion administrativa caduca a los 15 minutos; en campanas largas
        // se renueva sola una vez y se repite la llamada.
        if (first.status === 401 && this.adminPassword && this.adminServerId) {
            const renew = await this.adminSession(this.adminServerId, this.adminPassword);
            if (renew.status === 200) {
                return this.req(method, path, body, { "X-Admin-Session": this.adminToken });
            }
        }
        return first;
    }

    /** Estado de un comando del agente (requiere sesion administrativa). */
    async command(serverId, commandId) {
        return this.admin("GET", `/api/server/${serverId}/commands/${commandId}`);
    }

    /** Eventos de un comando (log incremental). */
    async commandEvents(serverId, commandId) {
        return this.admin("GET", `/api/server/${serverId}/commands/${commandId}/events`);
    }
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(fn, { timeout = 600000, interval = 4000, label = "condicion" } = {}) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
        last = await fn();
        if (last?.ok) return last;
        await sleep(interval);
    }
    return { ok: false, timeout: true, label, last };
}

/**
 * Pregunta al backend por un comando hasta que llega a estado terminal.
 * La VM de pruebas es lenta: el timeout por defecto es amplio.
 */
async function waitCommand(api, serverId, commandId, { timeout = 900000, interval = 5000, label = "" } = {}) {
    return waitFor(async () => {
        const r = await api.command(serverId, commandId);
        const c = r.json?.command || r.json;
        const status = c?.status;
        const terminal = ["COMPLETED", "FAILED", "CANCELLED", "BLOCKED"].includes(status);
        return { ok: terminal, status, command: c, raw: r };
    }, { timeout, interval, label: label || `comando ${commandId}` });
}

function sshExec({ host, port, user, password, key, command, stdin = null, timeout = 600000 }) {
    return new Promise((resolve) => {
        const conn = new Client();
        let stdout = "";
        let stderr = "";
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            try { conn.end(); } catch { /* ya cerrada */ }
            resolve(result);
        };
        const timer = setTimeout(() => finish({ code: -1, stdout, stderr: stderr + "\n[timeout]", timeout: true }), timeout);
        conn.on("ready", () => {
            conn.exec(command, (err, stream) => {
                if (err) { clearTimeout(timer); return finish({ code: -1, stdout, stderr: err.message }); }
                stream.on("data", (d) => { stdout += d.toString(); });
                stream.stderr.on("data", (d) => { stderr += d.toString(); });
                stream.on("close", (code) => { clearTimeout(timer); finish({ code, stdout, stderr }); });
                // Las contrasenas de sudo -S viajan por stdin, nunca por la linea de comandos.
                if (stdin !== null && stdin !== undefined) {
                    stream.end(String(stdin));
                }
            });
        });
        conn.on("error", (err) => { clearTimeout(timer); finish({ code: -1, stdout, stderr: stderr + err.message, connectError: true }); });
        conn.connect({
            host,
            port,
            username: user,
            password,
            privateKey: key,
            readyTimeout: 120000,
            tryKeyboard: false
        });
    });
}

/**
 * Comilla un argumento para que el shell exterior (el del usuario SSH)
 * no expanda $(), backticks ni comillas antes de pasar el comando a
 * `sudo ... bash -lc`. Sin esto, por ejemplo, `$(docker volume ...)`
 * se ejecutaba como el usuario SSH en vez de dentro del bash root.
 */
function shellQuote(text) {
    return `'${String(text).replace(/'/g, "'\\''")}'`;
}

/** Ejecuta un comando con sudo -S usando la contrasena por stdin. */
function sudoCommand(password, command) {
    return `sudo -S -p '' bash -lc ${shellQuote(command)}`;
}

/**
 * Envuelve sshExec para comandos con sudo: manda la contrasena por stdin,
 * que es lo que espera `sudo -S`.
 */
function sshSudo({ password, command, timeout = 600000, ...rest }) {
    return sshExec({
        ...rest,
        password,
        command: sudoCommand(password, command),
        stdin: `${password}\n`,
        timeout
    });
}

function newId(prefix = "lab") {
    return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
}

/** Registra una linea de evidencia con marca de tiempo. */
function evidence(logger, tag, detail) {
    const line = `${new Date().toISOString()} [${tag}] ${typeof detail === "string" ? detail : JSON.stringify(detail)}`;
    console.log(line);
    logger.push(line);
}

module.exports = { Api, sleep, waitFor, waitCommand, sshExec, sshSudo, sudoCommand, shellQuote, newId, evidence, readState, BASE };
