/* Que esta haciendo dnf en la VM. */
const { sshSudo } = require("./lib");

const CMD = [
    "ps -eo pid,etime,stat,args | grep -E 'dnf|rpm|tail' | grep -v grep | head -8",
    "echo '--- locks ---'",
    "ls -l /var/cache/dnf/*.lock /var/lib/dnf/*.lock 2>/dev/null | head -4 || true",
    "echo '--- dnf log ---'",
    "tail -5 /var/log/dnf5.log 2>/dev/null || tail -5 /var/log/dnf.log 2>/dev/null || echo SIN_LOG"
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
