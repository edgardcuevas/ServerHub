/* Comprueba y reinicia el agente tras actualizar el paquete. */
const fs = require("fs");
const path = require("path");
const { sshSudo } = require("./lib");

const CMD = [
    "grep '\"version\"' /opt/serverhub-agent/package.json",
    "systemctl is-active serverhub-agent || true",
    "systemctl restart serverhub-agent",
    "sleep 6",
    "systemctl is-active serverhub-agent || true",
    "journalctl -u serverhub-agent -n 8 --no-pager"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1", port: Number(process.argv[2] || 2222),
        user: "edgard", password: process.argv[3] || "LabPass2026A1",
        command: CMD, timeout: 240000
    });
    fs.writeFileSync(path.join(__dirname, "..", "logs", "agent-version.log"), r.stdout + "\n" + r.stderr);
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
