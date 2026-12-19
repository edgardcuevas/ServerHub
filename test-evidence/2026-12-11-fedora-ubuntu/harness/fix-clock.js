/* Sincroniza el reloj de la VM con el del host (la suspension lo desfasa). */
const fs = require("fs");
const path = require("path");
const { sshSudo } = require("./lib");

(async () => {
    const utc = new Date().toISOString().slice(0, 19).replace("T", " ");
    const cmd = [
        "timedatectl set-ntp false || true",
        `date -u -s '${utc}'`,
        "hwclock --systohc || true",
        "timedatectl set-ntp true || true",
        "sleep 3",
        "date -u",
        "timedatectl | head -5"
    ].join("; ");

    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2222),
        user: process.argv[3] || "edgard",
        password: process.argv[4] || "LabPass2026A1",
        command: cmd,
        timeout: 240000
    });

    fs.writeFileSync(
        path.join(__dirname, "..", "logs", "clock-sync.log"),
        `${new Date().toISOString()} host=${utc}\nexit=${r.code}\n${r.stdout}\n${r.stderr}`
    );
    console.log("host utc:", utc);
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
