/* Quita la regla http añadida durante el diagnostico manual. */
const { sshSudo } = require("./lib");

const CMD = [
    "firewall-cmd --permanent --remove-service=http",
    "firewall-cmd --reload",
    "firewall-cmd --list-all"
].join(" && ");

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
