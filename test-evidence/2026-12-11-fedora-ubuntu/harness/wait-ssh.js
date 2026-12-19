/*
 * Espera a que SSH responda en la VM y ejecuta un comando de comprobacion.
 * Uso: node wait-ssh.js <host> <port> <user> <pass> [intentos] [segundos]
 */
const { sshExec, sleep } = require("./lib");

const [host, port, user, pass, intentosArg, esperaArg] = process.argv.slice(2);
const intentos = Number(intentosArg || 90);
const espera = Number(esperaArg || 20);

(async () => {
    for (let i = 1; i <= intentos; i += 1) {
        const r = await sshExec({
            host,
            port: Number(port),
            user,
            password: pass,
            command: "echo SERVERHUB_SSH_OK; cat /etc/fedora-release 2>/dev/null || cat /etc/os-release | head -3",
            timeout: 20000
        });
        const ok = r.code === 0 && r.stdout.includes("SERVERHUB_SSH_OK");
        const detalle = ok ? "\n" + r.stdout : " " + String(r.stderr || "").slice(0, 120);
        console.log(`${new Date().toISOString()} intento ${i}/${intentos} -> ${ok ? "OK" : "sin ssh"}${detalle}`);
        if (ok) process.exit(0);
        await sleep(espera * 1000);
    }
    console.log("SSH no respondio en el tiempo previsto");
    process.exit(1);
})();
