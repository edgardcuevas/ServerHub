/* Diagnostico del fallo de scriptlets rpm (exit 127) en Fedora. */
const { sshSudo } = require("./lib");

const CMD = [
    "echo '=== sh ==='",
    "ls -l /bin/sh /usr/bin/sh 2>&1",
    "sh -c 'echo SHELL_OK' || echo SHELL_FALLA",
    "echo '=== versiones ==='",
    "rpm -q bash glib2 systemd kernel 2>&1",
    "echo '=== scriptlet de glib2 ==='",
    "rpm -q --scripts glib2 | head -20",
    "echo '=== ruta del agente ==='",
    "systemctl cat serverhub-agent | grep -E 'Environment|ExecStart|Protect|PATH' | head -10",
    "echo '=== avc ==='",
    "ausearch -m avc -ts recent 2>/dev/null | tail -5 || echo SIN_AVC",
    "echo '=== rpm -Va ==='",
    "rpm -Va 2>&1 | head -10"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: CMD,
        timeout: 600000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
