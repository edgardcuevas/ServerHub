/* Reinstala la ultima version publicada del agente en la VM de laboratorio. */
const { sshSudo, readState } = require("./lib");

(async () => {
    const state = readState(process.argv[2] || "ubuntu");
    const inner = state.installCommand.replace("| sudo bash", "| bash");
    const r = await sshSudo({
        host: "127.0.0.1",
        port: Number(process.argv[3] || 2222),
        user: process.argv[4] || "edgard",
        password: process.argv[5] || "LabPass2026A1",
        command: `${inner} 2>&1 | tail -12; sleep 2; systemctl is-active serverhub-agent`,
        timeout: 1500000
    });
    console.log("exit", r.code);
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));
})();
