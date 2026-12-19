/* Completa el upgrade pendiente y reinicia la VM. */
const { sshSudo, sleep } = require("./lib");

const CMD = [
    "echo '=== upgrade completo ==='",
    "dnf -y upgrade --allowerasing --refresh 2>&1 | tail -35",
    "echo '=== estado ==='",
    "systemctl is-system-running 2>&1 | head -2",
    "systemctl --failed --no-pager 2>&1 | head -12",
    "echo '=== reboot ==='",
    "sync; systemctl reboot"
].join("; ");

(async () => {
    try {
        const r = await sshSudo({
            host: "127.0.0.1",
            port: 2223,
            user: "edgard",
            password: "edgard8391",
            command: CMD,
            timeout: 3600000
        });
        console.log("exit", r.code);
        console.log(r.stdout);
        if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
    } catch (e) {
        // El reinicio corta la conexion: es lo esperado.
        console.log("conexion cerrada por el reinicio:", e.message);
    }
})();
