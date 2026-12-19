/* Procesos del agente, docker y compose durante el rollback atascado. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- ps ---'",
            "ps -eo pid,ppid,etime,stat,pcpu,args --sort=-pcpu | head -18",
            "echo '--- docker ps -a ---'",
            "docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'",
            "echo '--- compose projects ---'",
            "docker compose ls -a 2>&1",
            "echo '--- agente ultimas lineas ---'",
            "journalctl -u serverhub-agent -n 8 --no-pager 2>&1 | tail -8",
            "echo '--- load ---'",
            "uptime"
        ].join("; "),
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
