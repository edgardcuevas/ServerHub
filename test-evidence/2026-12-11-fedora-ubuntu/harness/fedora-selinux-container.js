/* Contexto SELinux real de un contenedor nuevo y logs de dockerd. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "docker rm -f sel-test >/dev/null 2>&1 || true",
            "docker run -d --name sel-test nginx:alpine sleep 120",
            "sleep 2",
            "echo '--- host ps -eZ ---'",
            "ps -eZ | grep -E 'sleep 120|sel-test|containerd-shim' | grep -v grep",
            "echo '--- inspect ---'",
            "docker inspect -f 'SecurityOpt={{json .HostConfig.SecurityOpt}} MountLabel={{.MountLabel}} ProcessLabel={{.ProcessLabel}}' sel-test 2>&1",
            "echo '--- attr dentro ---'",
            "docker exec sel-test sh -c 'cat /proc/self/attr/current; echo; id' 2>&1",
            "echo '--- logs dockerd selinux ---'",
            "journalctl -u docker --since '5 minutes ago' --no-pager 2>&1 | grep -iE 'selinux|label|denied' | tail -20 || true",
            "echo '--- AVC hoy ---'",
            "ausearch -m avc -ts today 2>/dev/null | tail -20 || true",
            "docker rm -f sel-test >/dev/null 2>&1 || true"
        ].join("; "),
        timeout: 240000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
