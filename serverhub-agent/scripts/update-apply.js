/**
 * Aplicador diferido de la actualizacion en Windows.
 *
 * Se lanza detached antes de cerrar el agente. Espera a que el
 * proceso del agente termine, intercambia directorios y deja el
 * marcador que el watchdog comprueba.
 */

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

function leerArgumentos(argv) {
  const valores = {};
  for (let i = 0; i < argv.length; i += 1) {
    const actual = argv[i];
    if (!actual.startsWith("--")) continue;
    if (actual === "--self") {
      if (i + 1 < argv.length && !String(argv[i + 1]).startsWith("--")) {
        valores.self = argv[i + 1];
        i += 1;
      } else {
        valores.self = true;
      }
      continue;
    }
    valores[actual.slice(2)] = argv[i + 1];
    i += 1;
  }
  return valores;
}

function esperarSalida(pid, timeoutMs) {
  return new Promise(resolve => {
    const fin = Date.now() + timeoutMs;
    const timer = setInterval(() => {
      let vivo = true;
      try { process.kill(Number(pid), 0); } catch { vivo = false; }
      if (!vivo || Date.now() >= fin) {
        clearInterval(timer);
        resolve(!vivo);
      }
    }, 500);
  });
}

function ejecutar(comando, args, opciones) {
  return new Promise(resolve => {
    execFile(comando, args, opciones || {}, () => resolve());
  });
}

async function main() {
  const args = leerArgumentos(process.argv.slice(2));
  const pid = Number(args.pid);
  const installDir = args["install-dir"];
  const stagingDir = args["staging-dir"];
  const backupDir = args["backup-dir"];
  const targetVersion = args["target-version"];
  const marker = args["started-marker"];

  const salio = await esperarSalida(pid, 30000);
  if (!salio) {
    process.exit(1);
  }

  try {
    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    if (fs.existsSync(installDir)) {
      fs.renameSync(installDir, backupDir);
    }
    fs.renameSync(stagingDir, installDir);

    const npm = process.env.SERVERHUB_NPM_BIN || (process.platform === "win32" ? "npm.cmd" : "npm");
    try {
      await ejecutar(npm, ["ci", "--omit=dev", "--no-audit", "--no-fund"], {
        cwd: installDir,
        timeout: 5 * 60 * 1000
      });
    } catch {
      // La instalacion de dependencias es best-effort.
    }

    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(
      marker,
      JSON.stringify({ version: targetVersion, startedAt: Date.now() }, null, 4) + "\n"
    );
  } catch {
    process.exit(1);
  }

  if (args.self) {
    try { fs.rmSync(args.self, { force: true }); } catch {}
  }
  process.exit(0);
}

if (require.main === module) {
  main().catch(() => process.exit(1));
}

module.exports = { leerArgumentos, esperarSalida };
