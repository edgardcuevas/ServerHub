/* Repara dpkg tras un kill a mitad de upgrade y comprueba apt. */
const { sshSudo } = require("./lib");

const CMD = [
    "export DEBIAN_FRONTEND=noninteractive",
    "echo '=== dpkg --configure -a ==='",
    "dpkg --configure -a 2>&1 | tail -20; echo CONFIGURE_EXIT=$?",
    "echo '=== apt-get -f install ==='",
    "apt-get -f install -y -o APT::Sandbox::User=root 2>&1 | tail -25; echo FIX_EXIT=$?",
    "echo '=== dpkg --audit ==='",
    "dpkg --audit; echo AUDIT_EXIT=$?",
    "echo '=== apt-get check ==='",
    "apt-get check 2>&1 | tail -5; echo CHECK_EXIT=$?"
].join("; ");

(async () => {
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[2] || 2222),
        user: "edgard",
        password: process.argv[3] || "LabPass2026A1",
        command: CMD,
        timeout: 1500000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 500));
})();
