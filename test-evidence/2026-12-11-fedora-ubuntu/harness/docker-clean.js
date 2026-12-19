/* Elimina contenedores de laboratorio que quedaron huerfanos. */
const { sshSudo } = require("./lib");

const NOMBRES = process.argv.slice(2);

(async () => {
    const cmd = [
        NOMBRES.length
            ? `docker rm -f ${NOMBRES.join(" ")} 2>&1 || true`
            : "echo 'sin nombres'",
        "docker ps -a --format '{{.Names}} {{.Status}}'",
        "free -m | head -2"
    ].join("; ");

    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2222,
        user: "edgard",
        password: "LabPass2026A1",
        command: cmd,
        timeout: 300000
    });

    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
