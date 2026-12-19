/* Detiene unattended-upgrades en la VM de laboratorio y libera el lock de dpkg.
 * Sin $() ni variables: el comando viaja dentro de comillas dobles. */
const fs = require("fs");
const path = require("path");
const { sshSudo } = require("./lib");

const CMD = [
    "systemctl stop unattended-upgrades 2>/dev/null || true",
    "systemctl mask unattended-upgrades 2>/dev/null || true",
    "fuser -k -TERM /var/lib/dpkg/lock-frontend 2>/dev/null || true",
    "sleep 3",
    "fuser /var/lib/dpkg/lock-frontend 2>/dev/null || echo LIBRE",
    "systemctl is-enabled unattended-upgrades 2>&1 || true",
    "ps -eo pid,etime,comm --sort=-pcpu | head -6"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1", port: Number(process.argv[2] || 2222),
        user: "edgard", password: process.argv[3] || "LabPass2026A1",
        command: CMD, timeout: 300000
    });
    fs.writeFileSync(path.join(__dirname, "..", "logs", "apt-unlock.log"), r.stdout + "\n" + r.stderr);
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
