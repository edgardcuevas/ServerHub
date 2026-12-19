/* Estado del arranque de docker durante la preparacion. */
const { sshSudo } = require("./lib");

const CMD = [
    "systemctl is-active docker; systemctl status docker --no-pager -l 2>&1 | head -12",
    "echo '--- procesos ---'",
    "ps -eo pid,etime,pcpu,comm | grep -E 'docker|containerd|runc' | grep -v grep",
    "echo '--- journal ---'",
    "journalctl -u docker -n 18 --no-pager 2>&1 | tail -18"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: CMD,
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
