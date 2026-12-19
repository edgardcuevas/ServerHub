/* Datos basicos de la VM Fedora. */
const { sshSudo } = require("./lib");

const CMD = [
    "cat /etc/fedora-release",
    "getenforce",
    "systemctl is-active firewalld sshd chronyd",
    "sudo -n true && echo SUDO_OK || echo SUDO_PIDE_CLAVE",
    "free -m | head -2",
    "df -h / | tail -1",
    "ip -4 addr show scope global | grep inet",
    "date -u"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2223),
        user: process.argv[3] || "edgard",
        password: process.argv[4] || "edgard8391",
        command: CMD,
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
