/* Estado tras reparar el rpm y reiniciar. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '=== systemd ==='",
    "systemctl is-system-running 2>&1",
    "systemctl --failed --no-pager 2>&1 | head -8",
    "echo '=== dnf ==='",
    "dnf -y upgrade 2>&1 | tail -6",
    "echo '=== selinux ==='",
    "getenforce",
    "restorecon -v /etc/hosts 2>&1 | head -3",
    "echo '=== agente ==='",
    "systemctl is-active serverhub-agent",
    "systemctl show serverhub-agent -p ExecMainStatus --value"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: CMD,
        timeout: 1800000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
