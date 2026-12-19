/* Estado de dpkg/apt y limpieza de procesos colgados. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '--- procesos ---'",
    "ps -eo pid,etime,comm,args --sort=-etime | grep -E 'apt|dpkg|unattended' | grep -v grep || true",
    "echo '--- lock ---'",
    "fuser -v /var/lib/dpkg/lock-frontend 2>&1 || echo SIN_LOCK",
    "echo '--- servicios ---'",
    "systemctl is-enabled unattended-upgrades || true",
    "systemctl is-active unattended-upgrades || true",
    "systemctl list-timers 'apt*' 'unattended*' --no-pager 2>/dev/null | head -8 || true",
    "echo '--- audit ---'",
    "dpkg --audit || true",
    "echo '--- fin ---'"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2222),
        user: "edgard",
        password: process.argv[3] || "LabPass2026A1",
        command: CMD,
        timeout: 300000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 500));
})();
