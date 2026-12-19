/* Cuantos paquetes quedan por actualizar segun la cache local. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: "dnf -C upgrade 2>&1 | tail -12",
        timeout: 600000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
})();
