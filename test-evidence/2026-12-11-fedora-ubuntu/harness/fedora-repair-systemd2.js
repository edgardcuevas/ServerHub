/* Alinea todo systemd a la version de updates y comprueba que arranque. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '=== versiones instaladas ==='",
    "rpm -qa 'systemd*' | sort | head -20",
    "echo '=== upgrade systemd ==='",
    "dnf -y upgrade --allowerasing 'systemd*' 2>&1 | tail -30",
    "echo '=== comprobar ==='",
    "rpm -qa 'systemd*' | sort | head -20",
    "ls -l /usr/lib64/libsystemd-shared-262*.so 2>&1 | head -3",
    "systemctl --version 2>&1 | head -2",
    "systemctl is-system-running 2>&1 | head -2"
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
