/* Verifica SELinux efectivo en Docker tras el agente 1.1.12. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- daemon.json ---'",
            "cat /etc/docker/daemon.json 2>&1",
            "echo '--- security options ---'",
            "docker info --format '{{json .SecurityOptions}}'",
            "echo '--- contenedores ---'",
            "ps -eZ | grep -E 'dockerd|containerd' | grep -v grep",
            "docker run --rm --entrypoint sh nginx:alpine -c 'echo attr:$(cat /proc/self/attr/current 2>&1)' 2>&1 | tail -3",
            "echo '--- AVC recientes ---'",
            "ausearch -m avc -ts recent 2>/dev/null | tail -5 || true"
        ].join("; "),
        timeout: 240000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
