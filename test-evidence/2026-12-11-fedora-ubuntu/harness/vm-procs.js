/* Procesos colgados en la VM y estado de sudo sin contrasena. */
const { sshSudo } = require("./lib");

const CMD = [
    "ps -eo pid,etime,stat,comm --sort=-etime | head -14",
    "echo '--- sudo ---'",
    "sudo -n true && echo SUDO_OK || echo SUDO_PIDE_CLAVE",
    "echo '--- docker ps corto ---'",
    "timeout 20 docker ps --format '{{.Names}}' || echo DOCKER_PS_TIMEOUT",
    "echo '--- sshd ---'",
    "ps -eo pid,etime,stat,comm | grep -E 'sshd|session' | head -10"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2222),
        user: "edgard",
        password: process.argv[3] || "LabPass2026A1",
        command: CMD,
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
