/* Procesos y CPU dentro de la VM (para ver si un build avanza). */
const { sshSudo } = require("./lib");

const CMD = [
    "uptime",
    "ps -eo pid,pcpu,pmem,etime,comm --sort=-pcpu | head -10",
    "docker ps --format '{{.Names}} {{.Status}}'"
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
})();
