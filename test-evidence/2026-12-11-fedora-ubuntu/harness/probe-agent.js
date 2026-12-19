/*
 * Sonda de diagnostico del agente en la VM (solo laboratorio).
 * Uso: node probe-agent.js --port 2222 --pass LabPass2026A1
 */
const fs = require("fs");
const path = require("path");
const { sshSudo } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

const CMD = [
    "echo '--- unit ---'",
    "systemctl cat serverhub-agent --no-pager | head -40",
    "echo '--- env file ---'",
    "ls -la /etc/serverhub-agent 2>/dev/null; cat /etc/serverhub-agent/agent.env 2>/dev/null",
    "echo '--- config en /opt ---'",
    "grep -RIn --exclude-dir=node_modules -E 'apiUrl|api-url|registration|SHUB-' /opt/serverhub-agent 2>/dev/null | head -20",
    "echo '--- log ---'",
    "journalctl -u serverhub-agent --no-pager -n 60",
].join("; ");

(async () => {
    const port = Number(arg("port", "2222"));
    const user = arg("user", "edgard");
    const pass = arg("pass", "LabPass2026A1");
    const r = await sshSudo({
        host: "127.0.0.1", port, user, password: pass,
        command: CMD, timeout: 240000
    });
    fs.writeFileSync(path.join(__dirname, "..", "logs", "probe-agent.log"), r.stdout + "\n--- stderr ---\n" + r.stderr);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("--- stderr ---\n" + r.stderr);
})();
