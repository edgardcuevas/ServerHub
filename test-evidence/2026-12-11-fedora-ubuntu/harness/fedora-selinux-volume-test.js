/* Prueba de comillas de sudoCommand y etiquetas SELinux de un volumen. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: [
            "echo '--- sustitucion de comandos bajo sudo ---'",
            "echo resultado=$(getenforce)",
            "echo '--- volumen de prueba SELinux ---'",
            "docker rm -f selvol-test >/dev/null 2>&1 || true",
            "docker volume rm selvol-test >/dev/null 2>&1 || true",
            "docker volume create selvol-test >/dev/null",
            "docker run --rm -v selvol-test:/data nginx:alpine sh -c 'echo hola > /data/keep.txt; echo attr=$(cat /proc/self/attr/current); cat /data/keep.txt' 2>&1 | tr -d '\\000'",
            "echo '--- etiqueta host ---'",
            "MP=$(docker volume inspect -f '{{.Mountpoint}}' selvol-test); echo MP=$MP; ls -Zd \"$MP\"",
            "docker volume rm selvol-test >/dev/null"
        ].join("; "),
        timeout: 240000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
