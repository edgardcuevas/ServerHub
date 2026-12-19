/*
 * Fase 3 / Fase 7: fuentes Git y ZIP.
 *
 * Casos:
 *   G1  repositorio publico con Dockerfile en la raiz
 *   G2  repositorio publico sin Dockerfile (plantilla Node)
 *   G3  URL Git invalida rechazada
 *   G4  repositorio privado sin deploy key -> pendiente de acceso
 *   Z1  ZIP con Dockerfile (flujo prepare-zip -> upload -> deploy)
 *   Z2  ZIP sin Dockerfile (plantilla Node)
 *   Z3  ZIP sin Dockerfile ni package.json -> fallo explicito
 *   Z4  ZIP corrupto -> fallo explicito (sin exito falso)
 *
 * Uso:
 *   node git-zip.js --label ubuntu --port 2222 --pass LabPass2026A1
 *        [--git-dockerfile URL] [--git-node URL] [--git-private URL]
 */
const fs = require("fs");
const path = require("path");
const { Api, sshSudo, waitFor, waitCommand, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

/* ---------- ZIP mínimo (método store, sin compresión) ---------- */

const CRC_TABLE = (() => {
    const table = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c;
    }
    return table;
})();

function crc32(buffer) {
    let crc = -1;
    for (let i = 0; i < buffer.length; i += 1) {
        crc = CRC_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ -1) >>> 0;
}

function dosDateTime(date = new Date()) {
    const time = ((date.getHours() & 0x1F) << 11) |
        ((date.getMinutes() & 0x3F) << 5) |
        (Math.floor(date.getSeconds() / 2) & 0x1F);
    const day = (((date.getFullYear() - 1980) & 0x7F) << 9) |
        (((date.getMonth() + 1) & 0x0F) << 5) |
        (date.getDate() & 0x1F);
    return { time, day };
}

/** Crea un ZIP en memoria a partir de un objeto {ruta: contenido}. */
function buildZip(files) {
    const { time, day } = dosDateTime();
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const [name, content] of Object.entries(files)) {
        const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
        const nameBuf = Buffer.from(name, "utf8");
        const crc = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034B50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(0, 8);          // store
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(day, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        local.writeUInt16LE(0, 28);
        locals.push(local, nameBuf, data);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014B50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(0, 10);
        central.writeUInt16LE(time, 12);
        central.writeUInt16LE(day, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt16LE(0, 30);
        central.writeUInt16LE(0, 32);
        central.writeUInt16LE(0, 34);
        central.writeUInt16LE(0, 36);
        central.writeUInt32LE(0, 38);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBuf);

        offset += local.length + nameBuf.length + data.length;
    }

    const centralBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054B50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(Object.keys(files).length, 8);
    eocd.writeUInt16LE(Object.keys(files).length, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...locals, centralBuf, eocd]);
}

/* ---------- Casos ---------- */

async function main() {
    const label = arg("label", "ubuntu");
    const port = Number(arg("port", "2222"));
    const user = arg("user", "edgard");
    const pass = arg("pass", "LabPass2026A1");
    const gitDockerfile = arg("git-dockerfile", "https://github.com/docker/welcome-to-docker");
    const gitNode = arg("git-node", "https://github.com/heroku/node-js-getting-started");
    const gitPrivate = arg("git-private", "git@github.com:edgard/lab-privado.git");

    const state = readState(label);
    const logDir = path.join(__dirname, "..", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, `git-zip-${label}.log`);
    // Se escribe al instante: si el proceso muere, la evidencia queda.
    fs.writeFileSync(logPath, `# Fase Git/ZIP (${label}) ${new Date().toISOString()}\n\n`);
    const log = [];
    const resultados = [];

    function caso(id, descripcion, ok, detalle) {
        resultados.push({ id, descripcion, ok, detalle });
        const linea = `${ok ? "PASS" : "FAIL"} ${id} ${descripcion} :: ${typeof detalle === "string" ? detalle : JSON.stringify(detalle)}`;
        console.log(linea);
        log.push(linea);
        fs.appendFileSync(logPath, linea + "\n\n");
    }

    const ssh = (cmd, timeout = 180000) => sshSudo({
        host: "127.0.0.1", port, user, password: pass, command: cmd, timeout
    });

    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login fallo: ${login.status}`);
    const adm = await api.adminSession(state.serverId, state.adminPassword);
    if (adm.status !== 200) throw new Error(`admin session fallo: ${adm.status}`);

    const apps = async () => (await api.admin("GET", `/api/server/${state.serverId}/apps`)).json?.applications || [];
    const appPorId = async (id) => (await apps()).find((a) => String(a.id) === String(id)) || null;
    const esperar = (id, estados, timeout = 1800000) => waitFor(async () => {
        const a = await appPorId(id);
        return { ok: estados.includes(a?.status), app: a, status: a?.status };
    }, { timeout, interval: 8000, label: `app ${id}` });
    const correr = async (r) => (r.status >= 200 && r.status < 300 && r.json?.commandId)
        ? waitCommand(api, state.serverId, r.json.commandId, { timeout: 3600000 })
        : { ok: false, status: `http-${r.status}`, raw: r.text };

    // ---------- G3: URL invalida (antes de crear nada pesado) ----------
    const invalido = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: `labgitbad${Date.now().toString().slice(-6)}`,
        sourceType: "GIT",
        source: "http://gitlab.com/alguien/repo"
    });
    caso("G3", "URL Git no valida rechazada al crear", invalido.status === 400, invalido.text.slice(0, 160));

    // ---------- G1: repositorio publico con Dockerfile ----------
    const reusoG1 = Number(arg("reuse-g1", "0")) || null;
    if (reusoG1) {
        // Se reutiliza una app GIT ya desplegada (build de ~30 min en la VM):
        // se comprueba contra la evidencia real en vez de reconstruirla.
        const app = await appPorId(reusoG1);
        const hist = await api.admin("GET", `/api/server/${state.serverId}/apps/${reusoG1}/deployments`);
        const ultimo = hist.json?.deployments?.[0];
        const psReuso = await ssh("docker ps --format '{{.Names}} {{.Image}}'");
        caso("G1a", "crear aplicacion GIT con Dockerfile", !!app && app.source_type === "GIT",
            `reutilizada app ${reusoG1} ${app?.name || ""} (${app?.source || ""})`);
        caso("G1b", "clonar, construir y arrancar repo publico",
            app?.status === "RUNNING" &&
                ultimo?.status === "COMPLETED" &&
                psReuso.stdout.includes(`serverhub-${app?.name}`),
            `estado=${app?.status} despliegue=${ultimo?.status} ${psReuso.stdout.split("\n").filter((l) => l.includes(app?.name || "###")).join(" ")}`);
    } else {
        const nombreG1 = `labgitdf${Date.now().toString().slice(-6)}`;
        const creadaG1 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
            name: nombreG1, sourceType: "GIT", source: gitDockerfile, internalPort: 3000
        });
        caso("G1a", "crear aplicacion GIT con Dockerfile", creadaG1.status === 201, creadaG1.text.slice(0, 200));
        if (creadaG1.status === 201) {
            const appG1 = creadaG1.json.application.id;
            const depG1 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appG1}/deploy`));
            const estG1 = await esperar(appG1, ["RUNNING", "FAILED"]);
            const psG1 = await ssh("docker ps --format '{{.Names}} {{.Image}}'");
            caso("G1b", "clonar, construir y arrancar repo publico",
                depG1.status === "COMPLETED" && estG1.status === "RUNNING" && psG1.stdout.includes(`serverhub-${nombreG1}`),
                `cmd=${depG1.status} estado=${estG1.status} ${psG1.stdout.split("\n").filter((l) => l.includes(nombreG1)).join(" ")}`);
        }
    }

    // ---------- G2: repositorio publico sin Dockerfile (plantilla Node) ----------
    const nombreG2 = `labgitnd${Date.now().toString().slice(-6)}`;
    const creadaG2 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreG2, sourceType: "GIT", source: gitNode, internalPort: 5000
    });
    caso("G2a", "crear aplicacion GIT sin Dockerfile", creadaG2.status === 201, creadaG2.text.slice(0, 200));
    if (creadaG2.status === 201) {
        const appG2 = creadaG2.json.application.id;
        const depG2 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appG2}/deploy`));
        const estG2 = await esperar(appG2, ["RUNNING", "FAILED"]);
        const psG2 = await ssh("docker ps --format '{{.Names}}'");
        caso("G2b", "plantilla Node generada y contenedor arriba",
            depG2.status === "COMPLETED" && estG2.status === "RUNNING" && psG2.stdout.includes(`serverhub-${nombreG2}`),
            `cmd=${depG2.status} estado=${estG2.status}`);
    }

    // ---------- G4: repositorio privado con deploy key (pendiente de acceso) ----------
    const nombreG4 = `labgitpv${Date.now().toString().slice(-6)}`;
    const creadaG4 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreG4, sourceType: "GIT_PRIVATE", source: gitPrivate, internalPort: 3000
    });
    if (creadaG4.status === 201) {
        const appG4 = creadaG4.json.application.id;
        const keyCmd = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appG4}/actions/deploy-key`));
        const clave = keyCmd.command?.result || keyCmd.raw || "";
        log.push(`## deploy key G4\n${JSON.stringify(clave, null, 2)}`);
        caso("G4", "repositorio privado con deploy key de solo lectura",
            false,
            "PENDIENTE: sin acceso a un repositorio privado real; clave generada pero no verificada");
    } else {
        caso("G4", "repositorio privado con deploy key de solo lectura", false,
            `no se pudo crear: ${creadaG4.status} ${creadaG4.text.slice(0, 160)}`);
    }

    // ---------- Z1: ZIP con Dockerfile ----------
    const nombreZ1 = `labzipdf${Date.now().toString().slice(-6)}`;
    const zipConDockerfile = buildZip({
        "Dockerfile": "FROM nginx:alpine\n",
        "index.html": "<h1>ServerHub ZIP</h1>\n"
    });
    const creadaZ1 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreZ1, sourceType: "ZIP", internalPort: 80
    });
    caso("Z1a", "crear aplicacion ZIP", creadaZ1.status === 201, creadaZ1.text.slice(0, 200));

    async function subirZip(appId, buffer, etiqueta) {
        const prep = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/prepare-zip`));
        const uploadPath = prep.command?.result?.uploadPath;
        if (prep.status !== "COMPLETED" || !uploadPath) {
            return { ok: false, detalle: `prepare-zip=${prep.status}` };
        }
        const trans = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/zip-upload`, {
            prepareCommandId: prep.command.id
        });
        if (trans.status !== 201 || !trans.json?.transferId) {
            return { ok: false, detalle: `zip-upload=${trans.status} ${trans.text.slice(0, 160)}` };
        }
        const put = await fetch(`http://localhost:3000/api/transfers/upload/${trans.json.transferId}`, {
            method: "PUT",
            headers: {
                Cookie: api.cookieHeader(),
                "X-CSRF-Token": api.csrf,
                "X-Admin-Session": api.adminToken,
                "Content-Type": "application/zip"
            },
            body: buffer
        });
        const putText = await put.text();
        log.push(`## ${etiqueta} upload ${put.status} ${putText}`);
        if (!put.ok) {
            return { ok: false, detalle: `upload=${put.status} ${putText.slice(0, 160)}` };
        }
        // El backend fija applications.source cuando el agente termina la subida.
        const listo = await waitFor(async () => {
            const a = await appPorId(appId);
            const source = String(a?.source || "");
            return {
                ok: source.includes(`app-${appId}`) && source.endsWith("source.zip"),
                source
            };
        }, { timeout: 300000, interval: 3000, label: `${etiqueta} source` });
        return { ok: listo.ok, detalle: `upload=${put.status} source=${listo.source}` };
    }

    if (creadaZ1.status === 201) {
        const appZ1 = creadaZ1.json.application.id;
        const subida = await subirZip(appZ1, zipConDockerfile, "Z1");
        caso("Z1b", "subir ZIP por el flujo prepare-zip", subida.ok, subida.detalle);
        if (subida.ok) {
            const depZ1 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appZ1}/deploy`));
            const estZ1 = await esperar(appZ1, ["RUNNING", "FAILED"]);
            const psZ1 = await ssh("docker ps --format '{{.Names}}'");
            caso("Z1c", "ZIP con Dockerfile desplegado",
                depZ1.status === "COMPLETED" && estZ1.status === "RUNNING" && psZ1.stdout.includes(`serverhub-${nombreZ1}`),
                `cmd=${depZ1.status} estado=${estZ1.status}`);
        }
    }

    // ---------- Z2: ZIP sin Dockerfile (plantilla Node) ----------
    const nombreZ2 = `labzipnd${Date.now().toString().slice(-6)}`;
    const lock = aggregateLock("labzipnode");
    const zipNode = buildZip({
        "package.json": JSON.stringify({
            name: "labzipnode",
            version: "1.0.0",
            private: true,
            scripts: { start: "node index.js" }
        }, null, 2),
        "package-lock.json": JSON.stringify(lock, null, 2),
        "index.js": "require('http').createServer((q,s)=>{s.end('zip node ok')}).listen(process.env.PORT||3000)\n"
    });
    const creadaZ2 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreZ2, sourceType: "ZIP", internalPort: 3000
    });
    if (creadaZ2.status === 201) {
        const appZ2 = creadaZ2.json.application.id;
        const subida = await subirZip(appZ2, zipNode, "Z2");
        caso("Z2a", "subir ZIP Node", subida.ok, subida.detalle);
        if (subida.ok) {
            const depZ2 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appZ2}/deploy`));
            const estZ2 = await esperar(appZ2, ["RUNNING", "FAILED"]);
            caso("Z2b", "ZIP sin Dockerfile usa plantilla Node",
                depZ2.status === "COMPLETED" && estZ2.status === "RUNNING",
                `cmd=${depZ2.status} estado=${estZ2.status}`);
        }
    } else {
        caso("Z2a", "crear aplicacion ZIP Node", false, creadaZ2.text.slice(0, 160));
    }

    // ---------- Z3: ZIP sin Dockerfile ni package.json ----------
    const nombreZ3 = `labzipnp${Date.now().toString().slice(-6)}`;
    const creadaZ3 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreZ3, sourceType: "ZIP", internalPort: 80
    });
    if (creadaZ3.status === 201) {
        const appZ3 = creadaZ3.json.application.id;
        const subida = await subirZip(appZ3, buildZip({ "README.md": "sin dockerfile\n" }), "Z3");
        const depZ3 = subida.ok
            ? await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appZ3}/deploy`))
            : { status: "no-subido" };
        const mensaje = JSON.stringify(depZ3.command?.error || depZ3.command?.result || depZ3.raw || "");
        caso("Z3", "ZIP sin Dockerfile ni package.json falla con mensaje claro",
            depZ3.status === "FAILED" && /Dockerfile|plantilla/i.test(mensaje),
            `cmd=${depZ3.status} ${mensaje.slice(0, 200)}`);
    }

    // ---------- Z4: ZIP corrupto ----------
    const nombreZ4 = `labzipcr${Date.now().toString().slice(-6)}`;
    const creadaZ4 = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreZ4, sourceType: "ZIP", internalPort: 80
    });
    if (creadaZ4.status === 201) {
        const appZ4 = creadaZ4.json.application.id;
        const corrupto = Buffer.from("esto no es un zip", "utf8");
        const subida = await subirZip(appZ4, corrupto, "Z4");
        const depZ4 = subida.ok
            ? await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appZ4}/deploy`))
            : { status: "no-subido" };
        const mensaje = JSON.stringify(depZ4.command?.error || depZ4.command?.result || depZ4.raw || "");
        caso("Z4", "ZIP corrupto falla sin exito falso",
            depZ4.status === "FAILED", `cmd=${depZ4.status} ${mensaje.slice(0, 200)}`);
    }

    final();

    function final() {
        const ok = resultados.every((r) => r.ok);
        fs.writeFileSync(path.join(logDir, `git-zip-${label}.json`), JSON.stringify(resultados, null, 2));
        console.log(`\nRESULTADO GIT/ZIP: ${ok ? "PASS" : "FAIL"} (${resultados.filter((r) => r.ok).length}/${resultados.length})`);
        process.exit(ok ? 0 : 1);
    }
}

/** package-lock mínimo válido para npm ci sin dependencias. */
function aggregateLock(name) {
    return {
        name,
        version: "1.0.0",
        lockfileVersion: 3,
        requires: true,
        packages: {
            "": { name, version: "1.0.0" }
        }
    };
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
