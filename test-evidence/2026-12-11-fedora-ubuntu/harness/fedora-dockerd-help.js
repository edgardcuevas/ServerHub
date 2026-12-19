/* Opciones de validacion y configuracion de dockerd. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: "dockerd --help 2>&1 | grep -iE 'validate|config-file|selinux'",
        timeout: 120000
    });
    console.log(r.stdout);
})();
