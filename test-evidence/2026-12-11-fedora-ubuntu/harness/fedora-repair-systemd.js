/* Repara paquetes base de systemd tras una transaccion rpm interrumpida. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '=== que provee la libreria ==='",
    "rpm -q --whatprovides 'libsystemd-shared-262-3.fc45.so()(64bit)' 2>&1 | head -3",
    "ls -l /usr/lib64/libsystemd-shared-262* 2>&1 | head -3",
    "echo '=== reinstalar systemd ==='",
    "dnf -y reinstall systemd systemd-libs systemd-pam systemd-udev 2>&1 | tail -25",
    "echo '=== comprobar ==='",
    "ls -l /usr/lib64/libsystemd-shared-262* 2>&1 | head -3",
    "systemctl --version 2>&1 | head -2",
    "rpm -Va systemd 2>&1 | head -5"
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
