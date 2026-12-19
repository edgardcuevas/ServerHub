/* Diagnostico de SELinux en Docker y del volumen nombrado. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- paquetes ---'",
            "rpm -q docker-ce docker-ce-cli containerd.io container-selinux selinux-policy-targeted 2>&1",
            "rpm -q --whatrequires container-selinux 2>&1 | head -6 || true",
            "dnf -q list container-selinux 2>&1 | tail -3 || true",
            "echo '--- daemon ---'",
            "ls -la /etc/docker 2>&1; cat /etc/docker/daemon.json 2>&1 || true",
            "echo '--- proceso dockerd ---'",
            "ps -eZ | grep -E 'dockerd|containerd' | grep -v grep",
            "echo '--- docker info ---'",
            "docker info 2>&1 | grep -iE 'selinux|security|storage' | head -10",
            "echo '--- sestatus ---'",
            "sestatus 2>&1 | head -12",
            "echo '--- volumen ---'",
            "docker volume ls; docker volume inspect labdata-labimg769347 2>&1 | head -20",
            "ls -ldZ /var/lib/docker/volumes/labdata-labimg769347 2>&1",
            "echo '--- selinux booleans ---'",
            "getsebool -a 2>/dev/null | grep -E 'container|virt' | head -20 || true"
        ].join("; "),
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
