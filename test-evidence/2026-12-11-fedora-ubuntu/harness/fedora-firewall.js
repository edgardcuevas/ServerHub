/* Diagnostico de firewalld y comandos que usa la preparacion. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '--- estado ---'",
    "systemctl is-active firewalld",
    "systemctl is-enabled firewalld 2>&1",
    "timeout 20 firewall-cmd --state; echo state_exit=$?",
    "timeout 20 firewall-cmd --list-all; echo list_exit=$?",
    "echo '--- reglas permanentes ---'",
    "timeout 20 firewall-cmd --permanent --list-all; echo perm_exit=$?",
    "echo '--- journal ---'",
    "journalctl -u firewalld -n 20 --no-pager 2>&1 | tail -20",
    "echo '--- dbus ---'",
    "systemctl is-active dbus",
    "echo '--- puerto ssh ---'",
    "sshd -T 2>/dev/null | grep -i '^port ' || true"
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
