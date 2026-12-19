/* Diagnostico del paso packages: estado real de apt/docker en la VM. */
const fs = require("fs");
const path = require("path");
const { sshSudo } = require("./lib");

const CMDS = {
    dpkg: "dpkg -l | awk '/^ii/ && /docker|containerd/ {print $2, $3}'",
    sources: "ls /etc/apt/sources.list.d/; grep -rh '^deb' /etc/apt/sources.list.d/ | head -20",
    policy: "apt-cache policy docker-ce docker-compose-plugin containerd.io 2>&1 | head -40",
    held: "apt-mark showhold; df -h / | tail -1",
    journal: "journalctl -u serverhub-agent --since '20 min ago' --no-pager | grep -iE 'E:|error|conflict|dpkg|100' | tail -40"
};

(async () => {
    const out = [];
    for (const [name, cmd] of Object.entries(CMDS)) {
        const r = await sshSudo({
            host: "127.0.0.1", port: Number(process.argv[2] || 2222),
            user: "edgard", password: process.argv[3] || "LabPass2026A1",
            command: cmd, timeout: 240000
        });
        out.push(`=== ${name} (${r.code}) ===\n${r.stdout}\n${r.stderr}`.trim());
    }
    fs.writeFileSync(path.join(__dirname, "..", "logs", "apt-diagnostico.log"), out.join("\n\n"));
    console.log(out.join("\n\n"));
})();
