/* Inspecciona etiquetas SELinux reales de Docker y volumenes en Fedora. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- estado ---'",
            "getenforce",
            "docker info --format '{{json .SecurityOptions}}'",
            "echo '--- dirs docker ---'",
            "ls -ldZ /var/lib/docker /var/lib/docker/volumes 2>&1",
            "ls -Zd /var/lib/docker/volumes/* 2>/dev/null | tail -10",
            "echo '--- prueba contenedor ---'",
            "docker run --rm --entrypoint sh nginx:alpine -c 'echo attr:$(cat /proc/self/attr/current 2>&1); ls -Zd / 2>&1 | head -2; ls -Z / 2>&1 | head -2' 2>&1 | head -12",
            "echo '--- avc recientes ---'",
            "ausearch -m avc -ts recent 2>/dev/null | tail -8 || true"
        ].join("; "),
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
