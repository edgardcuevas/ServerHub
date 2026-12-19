/* Valida si daemon.json acepta selinux-enabled. */
const { sshSudo } = require("./lib");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: "printf '{\"selinux-enabled\": true}\\n' > /tmp/dj-test.json; dockerd --validate --config-file /tmp/dj-test.json; echo val_exit=$?; rm -f /tmp/dj-test.json",
        timeout: 120000
    });
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
