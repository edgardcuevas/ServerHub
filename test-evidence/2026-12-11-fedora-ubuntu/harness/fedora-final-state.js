/* Estado final de la VM Fedora tras la campana. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- os ---'",
            "grep -E '^(NAME|VERSION)=' /etc/os-release",
            "echo '--- selinux ---'",
            "getenforce",
            "docker info --format '{{json .SecurityOptions}}'",
            "cat /etc/docker/daemon.json",
            "echo '--- docker ---'",
            "docker version --format '{{.Server.Version}}'",
            "docker compose version",
            "docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'",
            "docker volume ls",
            "echo '--- firewall ---'",
            "systemctl is-active firewalld",
            "firewall-cmd --list-services",
            "echo '--- agente ---'",
            "systemctl is-active serverhub-agent",
            "node -e \"console.log(require('/opt/serverhub-agent/package.json').version)\""
        ].join("; "),
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
