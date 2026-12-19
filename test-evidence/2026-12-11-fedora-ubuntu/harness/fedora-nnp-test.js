/* Compara un reinstall con y sin NoNewPrivileges para aislar los scriptlets 127. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '=== AVC recientes ==='",
    "ausearch -m avc -ts recent 2>/dev/null | tail -12 || echo SIN_AVC",
    "echo '=== reinstall CON NoNewPrivileges=yes ==='",
    "systemd-run --wait --quiet --pipe -p NoNewPrivileges=yes dnf -y reinstall man-db 2>&1 | tail -8",
    "echo '=== reinstall SIN NoNewPrivileges ==='",
    "systemd-run --wait --quiet --pipe -p NoNewPrivileges=no dnf -y reinstall man-db 2>&1 | tail -8"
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
