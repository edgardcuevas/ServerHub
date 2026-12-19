/*
 * Ajusta la unidad systemd instalada en la VM Fedora al endurecimiento
 * actual (sin NoNewPrivileges) y reinicia el agente.
 * Equivale a reinstalar la unidad desde la plantilla del agente 1.1.10.
 */
const { sshSudo } = require("./lib");

const CMD = [
    "sed -i '/^NoNewPrivileges=/d' /etc/systemd/system/serverhub-agent.service",
    "systemctl daemon-reload",
    "systemctl restart serverhub-agent",
    "sleep 4",
    "echo '--- NoNewPrivileges efectivo ---'",
    "systemctl show serverhub-agent -p NoNewPrivileges",
    "echo '--- estado ---'",
    "systemctl is-active serverhub-agent",
    "echo '--- directivas ---'",
    "systemctl cat serverhub-agent | grep -E '^(NoNewPrivileges|Protect|Restrict|UMask)'"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: CMD,
        timeout: 300000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
