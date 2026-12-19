/*
 * Construye una ISO con etiqueta OEMDRV que contiene ks.cfg.
 *
 * Anaconda busca automaticamente /ks.cfg en un volumen montado con la
 * etiqueta OEMDRV, asi que no hace falta tocar el menu GRUB ni teclear
 * nada por la consola de VirtualBox.
 *
 * Uso: node make-ks-iso.js <host> <port> <user> <pass>
 */
const fs = require("fs");
const path = require("path");
const { Client } = require("ssh2");
const { sshSudo, sleep } = require("./lib");

const KS = path.join(__dirname, "..", "fedora", "fedora.ks");
const DESTINO = path.join(__dirname, "..", "fedora", "ks-oemdrv.iso");

function sftpDownload({ host, port, user, password, remote, local }) {
    return new Promise((resolve, reject) => {
        const conn = new Client();
        conn.on("ready", () => {
            conn.sftp((err, sftp) => {
                if (err) { conn.end(); return reject(err); }
                sftp.fastGet(remote, local, (error) => {
                    conn.end();
                    if (error) reject(error);
                    else resolve(true);
                });
            });
        });
        conn.on("error", reject);
        conn.connect({ host, port, username: user, password, readyTimeout: 120000 });
    });
}

(async () => {
    const host = process.argv[2] || "127.0.0.1";
    const port = Number(process.argv[3] || 2222);
    const user = process.argv[4] || "edgard";
    const pass = process.argv[5] || "LabPass2026A1";

    const ks = fs.readFileSync(KS, "utf8");
    const b64 = Buffer.from(ks, "utf8").toString("base64");

    const comando = [
        "rm -rf /tmp/ksdir && mkdir -p /tmp/ksdir",
        `printf %s '${b64}' | base64 -d > /tmp/ksdir/ks.cfg`,
        "(command -v genisoimage >/dev/null 2>&1 || command -v xorriso >/dev/null 2>&1 || (export DEBIAN_FRONTEND=noninteractive; apt-get install -y -o APT::Sandbox::User=root genisoimage >/tmp/ks-install.log 2>&1 || tail -5 /tmp/ks-install.log))",
        "rm -f /tmp/ks-oemdrv.iso",
        "(command -v genisoimage >/dev/null 2>&1 && genisoimage -quiet -V OEMDRV -r -J -o /tmp/ks-oemdrv.iso /tmp/ksdir) || (command -v xorriso >/dev/null 2>&1 && xorriso -as mkisofs -quiet -V OEMDRV -r -J -o /tmp/ks-oemdrv.iso /tmp/ksdir) || echo SIN_HERRAMIENTA",
        "ls -l /tmp/ks-oemdrv.iso 2>/dev/null || true",
        "sha256sum /tmp/ks-oemdrv.iso 2>/dev/null || true"
    ].join("; ");

    const r = await sshSudo({ host, port, user, password: pass, command: comando, timeout: 900000 });
    console.log(r.stdout);
    if (r.stderr.trim()) console.log("stderr:", r.stderr.slice(0, 400));

    await sftpDownload({
        host, port, user, password: pass,
        remote: "/tmp/ks-oemdrv.iso",
        local: DESTINO
    });
    console.log("ISO local:", DESTINO, fs.statSync(DESTINO).size, "bytes");
})();
