/* Reproduce el comando exacto del paso packages y muestra el error real. */
const fs = require("fs");
const path = require("path");
const { sshSudo } = require("./lib");

const UPGRADE = "DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade";
const INSTALL = "DEBIAN_FRONTEND=noninteractive apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin";
const TOP = "top -bn1 | head -15";
const PS = "ps -eo pid,pcpu,pmem,etime,comm --sort=-pcpu | head -12";

(async () => {
    const opts = {
        host: "127.0.0.1", port: Number(process.argv[2] || 2222),
        user: "edgard", password: process.argv[3] || "LabPass2026A1",
        timeout: 1200000
    };
    const out = [];
    for (const [name, cmd] of Object.entries({ top: TOP, ps: PS, upgrade: UPGRADE, install: INSTALL })) {
        const t = Date.now();
        const r = await sshSudo({ ...opts, command: cmd });
        out.push(`=== ${name} exit=${r.code} (${Math.round((Date.now() - t) / 1000)}s) ===\n${r.stdout}\n${r.stderr}`);
        if (name === "upgrade" && r.code !== 0) {
            // Continua para ver si install tambien falla.
        }
    }
    fs.writeFileSync(path.join(__dirname, "..", "logs", "apt-repro.log"), out.join("\n\n"));
    console.log(out.join("\n\n").slice(0, 6000));
})();
