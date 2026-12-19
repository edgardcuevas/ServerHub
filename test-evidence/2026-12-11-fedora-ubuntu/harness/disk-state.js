/* Uso de disco y espacio de Docker en la VM. */
const { sshSudo } = require("./lib");

const CMD = [
    "df -h / /var/lib/docker 2>/dev/null | sed 's/  */ /g'",
    "docker system df 2>&1",
    "sudo du -sh /var/lib/docker 2>/dev/null || true"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2222),
        user: "edgard",
        password: process.argv[3] || "LabPass2026A1",
        command: CMD,
        timeout: 240000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
