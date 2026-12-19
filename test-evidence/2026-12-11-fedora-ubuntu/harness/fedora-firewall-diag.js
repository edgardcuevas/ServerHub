/* Journal del arranque anterior del agente y prueba controlada de firewall-cmd. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '--- boots ---'",
    "journalctl --list-boots --no-pager 2>&1 | tail -4",
    "echo '--- agente boot anterior (final) ---'",
    "journalctl -b -1 -u serverhub-agent --no-pager 2>&1 | tail -40",
    "echo '--- prueba add-service http con timeout 15 ---'",
    "timeout 15 firewall-cmd --permanent --add-service=http; echo add_http_exit=$?",
    "timeout 15 firewall-cmd --reload; echo reload_exit=$?",
    "timeout 15 firewall-cmd --list-all; echo list_exit=$?"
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
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 500));
})();
