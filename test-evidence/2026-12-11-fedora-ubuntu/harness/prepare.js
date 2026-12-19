/*
 * Fase 1 / Fase 6: preparacion del servidor por el flujo normal.
 *  1) INSPECT + FULL desde el panel.
 *  2) Espera al estado terminal de todos los pasos.
 *  3) Repite FULL para comprobar idempotencia.
 *  4) Comprueba por SSH: docker, compose, red serverhub-edge, caddy,
 *     firewall, SELinux (si aplica) y hello-world.
 *
 * Uso: node prepare.js --label ubuntu --port 2222 --pass LabPass2026A1
 */
const fs = require("fs");
const path = require("path");
const { Api, sshSudo, waitFor, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

const TERMINAL = ["COMPLETED", "FAILED", "BLOCKED"];

async function esperarPreparacion(api, serverId, timeout = 7200000) {
    return waitFor(async () => {
        const r = await api.admin("GET", `/api/server/${serverId}/preparation`);
        const prep = r.json?.preparation;
        const steps = r.json?.steps || [];
        if (process.env.SH_VERBOSE) {
            const resumen = steps.map((s) => `${s.step}:${s.status}`).join(" ");
            console.log(`  ${new Date().toISOString()} prep=${prep?.status} ${resumen}`);
        }
        return { ok: TERMINAL.includes(prep?.status), json: r.json, status: prep?.status };
    }, { timeout, interval: 15000, label: "preparacion" });
}

async function run(api, state, mode, log) {
    console.log(`\n=== Preparacion modo ${mode} ===`);
    const inicio = await api.admin("POST", `/api/server/${state.serverId}/preparation`, { mode });
    console.log("respuesta inicio:", inicio.status, inicio.text.slice(0, 300));
    log.push(`## ${new Date().toISOString()} inicio ${mode}: ${inicio.status} ${inicio.text}`);

    const fin = await esperarPreparacion(api, state.serverId);
    const prep = fin.json?.preparation;
    const steps = fin.json?.steps || [];
    console.log("estado final:", prep?.status);
    for (const s of steps) {
        console.log(`  - ${s.step}: ${s.status}${s.error ? " :: " + s.error : ""}`);
    }
    log.push(`## estado ${mode}: ${prep?.status}\n` + JSON.stringify({ preparation: prep, steps }, null, 2));
    return { prep, steps, ok: fin.ok && prep?.status === "COMPLETED" };
}

async function main() {
    const label = arg("label", "ubuntu");
    const port = Number(arg("port", "2222"));
    const user = arg("user", "edgard");
    const pass = arg("pass", "LabPass2026A1");
    const state = readState(label);
    const logDir = path.join(__dirname, "..", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const log = [`# Fase preparacion (${label}) ${new Date().toISOString()}`];

    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login fallo: ${login.status}`);
    const adm = await api.adminSession(state.serverId, state.adminPassword);
    if (adm.status !== 200) throw new Error(`admin session fallo: ${adm.status} ${adm.text}`);

    const primera = await run(api, state, "FULL", log);
    const segunda = await run(api, state, "FULL", log);

    // Comparar pasos entre las dos ejecuciones (idempotencia).
    const normalizar = (steps) => steps.map((s) => ({ step: s.step, status: s.status, changed: s.result?.changed }));
    const a = JSON.stringify(normalizar(primera.steps));
    const b = JSON.stringify(normalizar(segunda.steps));
    console.log(`\nIdempotencia: primera ${primera.prep?.status}, segunda ${segunda.prep?.status}, mismos pasos=${a === b}`);
    log.push(`## idempotencia: primera=${primera.prep?.status} segunda=${segunda.prep?.status} iguales=${a === b}`);

    // Comprobaciones reales por SSH.
    const comandos = {
        os: "cat /etc/os-release | head -3",
        docker: "docker --version",
        compose: "docker compose version",
        red: "docker network inspect serverhub-edge -f '{{.Name}}'",
        contenedores: "docker ps --format '{{.Names}}'",
        caddy: "docker ps --filter name=serverhub-caddy --format '{{.Names}} {{.Status}}'",
        selinux: "getenforce 2>/dev/null || echo sin-selinux",
        firewall_fedora: "firewall-cmd --state 2>/dev/null || echo sin-firewalld",
        firewall_ubuntu: "ufw status 2>/dev/null || echo sin-ufw"
    };

    const salida = {};
    for (const [nombre, cmd] of Object.entries(comandos)) {
        const r = await sshSudo({
            host: "127.0.0.1", port, user, password: pass,
            command: cmd, timeout: 180000
        });
        salida[nombre] = { code: r.code, out: (r.stdout || "").trim(), err: (r.stderr || "").trim().slice(0, 300) };
        console.log(`${nombre}: ${salida[nombre].out || salida[nombre].err}`);
    }
    log.push(`## comprobaciones SSH\n${JSON.stringify(salida, null, 2)}`);

    const hello = await sshSudo({
        host: "127.0.0.1", port, user, password: pass,
        command: "docker run --rm hello-world", timeout: 600000
    });
    console.log("\nhello-world exit:", hello.code);
    console.log((hello.stdout || "").split("\n").slice(0, 8).join("\n"));
    log.push(`## hello-world exit=${hello.code}\n${hello.stdout}\n${hello.stderr}`);

    fs.writeFileSync(path.join(logDir, `prepare-${label}.log`), log.join("\n\n"));

    const ok = primera.ok && segunda.ok && hello.code === 0;
    console.log("\nRESULTADO PREPARACION:", ok ? "PASS" : "FAIL");
    process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
