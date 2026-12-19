/* Opciones SELinux de dockerd y unidad systemd instalada. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- dockerd help selinux ---'",
            "dockerd --help 2>&1 | grep -i -C1 selinux || true",
            "echo '--- unidad docker ---'",
            "systemctl cat docker.service 2>&1 | head -50",
            "echo '--- drop-ins ---'",
            "ls -la /etc/systemd/system/docker.service.d /usr/lib/systemd/system/docker.service.d 2>&1 || true",
            "echo '--- config plugins ---'",
            "ls -la /etc/docker /etc/containerd 2>&1 || true"
        ].join("; "),
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
