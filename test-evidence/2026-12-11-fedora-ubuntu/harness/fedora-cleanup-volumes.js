/* Elimina los volumenes nombrados que dejaron las apps de laboratorio. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: "docker volume rm labdata-labimg298977 labdata-labimg769347 2>&1; docker volume ls",
        timeout: 180000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
})();
