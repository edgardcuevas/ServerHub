/* Estado del daemon Docker y del contenedor de preparacion colgado. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '--- date ---'",
    "date -u",
    "echo '--- docker version ---'",
    "timeout 40 docker version --format '{{.Server.Version}}' 2>&1; echo VERSION_EXIT=$?",
    "echo '--- docker info ---'",
    "timeout 40 docker info --format 'containers={{.Containers}} running={{.ContainersRunning}}' 2>&1; echo INFO_EXIT=$?",
    "echo '--- docker network ls ---'",
    "timeout 40 docker network ls 2>&1; echo NET_EXIT=$?",
    "echo '--- docker ps ---'",
    "timeout 40 docker ps -a 2>&1; echo PS_EXIT=$?",
    "echo '--- carga ---'",
    "uptime",
    "ps -eo pid,pcpu,etime,comm --sort=-pcpu | head -8",
    "echo '--- fin ---'"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2222),
        user: "edgard",
        password: process.argv[3] || "LabPass2026A1",
        command: CMD,
        timeout: 400000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
