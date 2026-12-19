/* Estado del servicio del agente tras los reinicios. */
const { sshSudo } = require("./lib");

const CMD = [
    "systemctl is-active serverhub-agent",
    "systemctl status serverhub-agent --no-pager -l 2>&1 | tail -12",
    "echo '--- config ---'",
    "ls -l /etc/serverhub-agent* 2>/dev/null || true",
    "cat /etc/serverhub-agent/config.json 2>/dev/null | sed 's/\"[a-f0-9]\\{16,\\}\"/\"<oculto>\"/g' | head -12 || true",
    "echo '--- journal ---'",
    "journalctl -u serverhub-agent -n 12 --no-pager 2>&1 | tail -12"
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
