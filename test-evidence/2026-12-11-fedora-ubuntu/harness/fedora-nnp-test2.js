/* Detalle del reinstall con NoNewPrivileges=yes y AVC asociados. */
const { sshSudo } = require("./lib");

const CMD = [
    "systemd-run --wait --pipe -p NoNewPrivileges=yes /bin/sh -c 'dnf -y reinstall man-db; echo DNF_EXIT=$?' 2>&1 | tail -25",
    "echo '=== AVC ==='",
    "ausearch -m avc -ts today 2>/dev/null | tail -20 || true",
    "echo '=== journal run ==='",
    "journalctl -u 'run-*' -n 15 --no-pager 2>&1 | tail -15"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: 2223,
        user: "edgard",
        password: "edgard8391",
        command: CMD,
        timeout: 1800000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 600));
})();
