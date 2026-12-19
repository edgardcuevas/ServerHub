/*
 * Instala el agente en la VM usando el flujo normal (install.sh) y espera
 * a que aparezca online en el backend.
 *
 * Uso: node install-agent.js --label ubuntu --port 2222 --user edgard --pass LabPass2026A1
 */
const fs = require("fs");
const path = require("path");
const { Api, sshSudo, waitFor, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

async function main() {
    const label = arg("label", "ubuntu");
    const port = Number(arg("port", "2222"));
    const user = arg("user", "edgard");
    const pass = arg("pass", "LabPass2026A1");
    const statePath = path.join(__dirname, `state-${label}.json`);
    const state = readState(label);
    const logPath = path.join(__dirname, "..", "logs", `agent-install-${label}.log`);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });

    // Mismo comando que muestra el panel, pero sin sudo: sudo lo pone ssh.
    const inner = state.installCommand.replace(/^curl/, "curl").replace("| sudo bash -s --", "| bash -s --");

    console.log("Comando de instalacion:\n" + inner);
    const r = await sshSudo({
        host: "127.0.0.1",
        port,
        user,
        password: pass,
        command: inner,
        timeout: 2400000
    });

    const evidence = [
        `# Instalacion del agente (${label}) ${new Date().toISOString()}`,
        `comando: ${inner}`,
        `exit: ${r.code}`,
        `--- stdout ---`,
        r.stdout,
        `--- stderr ---`,
        r.stderr
    ].join("\n");
    fs.writeFileSync(logPath, evidence);
    console.log(evidence);

    if (r.code !== 0) {
        console.log("La instalacion no termino con exito; se revisa el estado del agente igualmente.");
    }

    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login fallo: ${login.status} ${login.text}`);

    const espera = await waitFor(async () => {
        const res = await api.req("GET", `/api/server/${state.serverId}/agent`);
        const agent = res.json?.agent || res.json;
        const online = agent?.connectionStatus === "online";
        return { ok: online, status: res.status, agent, raw: res.text.slice(0, 300) };
    }, { timeout: 1800000, interval: 10000, label: "agente online" });

    console.log(JSON.stringify(espera, null, 2));
    fs.appendFileSync(logPath, `\n\n# Estado final del agente\n${JSON.stringify(espera, null, 2)}\n`);

    if (!espera.ok) {
        console.error("El agente no aparecio online a tiempo.");
        process.exit(1);
    }

    state.agentVersion = espera.agent?.version;
    fs.writeFileSync(statePath, JSON.stringify(state, null, 4));
    console.log("Agente online, version", state.agentVersion);
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
