/* Espacio y montajes que ve dnf para /usr/lib/modules. */
const { sshSudo } = require("./lib");

const CMD = [
    "df -h / /usr /usr/lib/modules 2>&1",
    "df -i / /usr/lib/modules 2>&1",
    "findmnt -T /usr/lib/modules 2>&1 | head -3",
    "ls -ld /usr/lib/modules /usr 2>&1",
    "du -sh /usr/lib/modules/* 2>/dev/null | sort -h | tail -6"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: CMD,
        timeout: 300000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 300));
})();
