/*
 * Fase 3 / Fase 7: Docker Compose, errores y rollback.
 *
 * Nota de laboratorio: el panel no ofrece editar la fuente de una aplicacion
 * ya creada, asi que para publicar "V2" se actualiza la columna source en la
 * base de pruebas con psql. El resto del flujo (deploy, rollback, estado) usa
 * solo la API publica.
 *
 * Uso: node compose.js --label ubuntu --port 2222 --pass LabPass2026A1
 */
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { Api, sshSudo, waitFor, waitCommand, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

const PSQL = "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe";

function psql(sql) {
    return new Promise((resolve) => {
        execFile(PSQL, ["-h", "localhost", "-U", "postgres", "-d", "serverhub", "-t", "-c", sql],
            { env: { ...process.env, PGPASSWORD: "ServerHub2026!" } },
            (err, stdout, stderr) => resolve({ code: err ? -1 : 0, stdout, stderr }));
    });
}

const COMPOSE_V1 = [
    "services:",
    "  web:",
    "    image: nginx:alpine"
].join("\n");

const COMPOSE_V2 = [
    "services:",
    "  web:",
    "    image: httpd:alpine"
].join("\n");

async function main() {
    const label = arg("label", "ubuntu");
    const port = Number(arg("port", "2222"));
    const user = arg("user", "edgard");
    const pass = arg("pass", "LabPass2026A1");
    const state = readState(label);
    const logDir = path.join(__dirname, "..", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const log = [`# Fase Compose/rollback (${label}) ${new Date().toISOString()}`];
    const resultados = [];

    function caso(id, descripcion, ok, detalle) {
        resultados.push({ id, descripcion, ok, detalle });
        const linea = `${ok ? "PASS" : "FAIL"} ${id} ${descripcion} :: ${typeof detalle === "string" ? detalle : JSON.stringify(detalle)}`;
        console.log(linea);
        log.push(linea);
    }

    const ssh = (cmd, timeout = 180000) => sshSudo({
        host: "127.0.0.1", port, user, password: pass,
        command: cmd, timeout
    });

    const api = new Api();
    await api.login(state.email, state.password);
    await api.adminSession(state.serverId, state.adminPassword);

    const lista = async () => (await api.admin("GET", `/api/server/${state.serverId}/apps`)).json?.applications || [];
    const appPorId = async (id) => (await lista()).find((a) => String(a.id) === String(id)) || null;
    const esperar = (id, estados, timeout = 900000) => waitFor(async () => {
        const a = await appPorId(id);
        return { ok: estados.includes(a?.status), app: a, status: a?.status };
    }, { timeout, interval: 8000, label: `app ${id}` });
    // Deploy responde 201 y las acciones 202; en ambos casos hay commandId.
    const correr = async (r) => (r.status >= 200 && r.status < 300 && r.json?.commandId)
        ? waitCommand(api, state.serverId, r.json.commandId, { timeout: 1800000 })
        : { ok: false, status: `http-${r.status}`, raw: r.text };

    // ---------- C1: Compose V1 ----------
    const nombre = `labcmp${Date.now().toString().slice(-6)}`;
    const creada = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombre, sourceType: "COMPOSE", source: COMPOSE_V1
    });
    caso("C1a", "crear aplicacion Compose V1", creada.status === 201, creada.text.slice(0, 200));
    if (creada.status !== 201) { final(); return; }
    const appId = creada.json.application.id;

    const dep1 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`));
    caso("C1b", "desplegar Compose V1", dep1.status === "COMPLETED", dep1.status);
    const est1 = await esperar(appId, ["RUNNING"]);
    const ps1 = await ssh("docker ps --format '{{.Image}}'");
    caso("C1c", "contenedor V1 en ejecucion", est1.ok && ps1.stdout.includes("nginx:alpine"), ps1.stdout.replace(/\n/g, " "));

    // ---------- C2: logs ----------
    const logs = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/logs`));
    caso("C2", "logs de Compose disponibles", logs.status === "COMPLETED" && String(logs.command?.result?.log || "").length > 0,
        `estado=${logs.status} bytes=${String(logs.command?.result?.log || "").length}`);

    // ---------- C3: stop / start / restart ----------
    const stop = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/stop`));
    const estStop = await esperar(appId, ["STOPPED"]);
    const psStop = await ssh("docker ps --format '{{.Image}}'");
    caso("C3a", "parar Compose", estStop.ok && !psStop.stdout.includes("nginx:alpine"), `cmd=${stop.status} estado=${estStop.status}`);

    const start = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/start`));
    const estStart = await esperar(appId, ["RUNNING"]);
    caso("C3b", "iniciar Compose", estStart.ok, `cmd=${start.status} estado=${estStart.status}`);

    const restart = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/restart`));
    const estRestart = await esperar(appId, ["RUNNING"]);
    caso("C3c", "reiniciar Compose", estRestart.ok, `cmd=${restart.status} estado=${estRestart.status}`);

    // ---------- C4: publicar V2 y desplegar ----------
    const sqlV2 = await psql(`UPDATE applications SET source = $q$${COMPOSE_V2}$q$ WHERE id = ${Number(appId)} RETURNING id;`);
    log.push(`## psql V2: ${sqlV2.stdout}${sqlV2.stderr}`);
    const dep2 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`));
    const est2 = await esperar(appId, ["RUNNING"]);
    const ps2 = await ssh("docker ps --format '{{.Image}}'");
    caso("C4", "desplegar Compose V2", dep2.status === "COMPLETED" && est2.ok && ps2.stdout.includes("httpd:alpine"),
        `cmd=${dep2.status} estado=${est2.status} ${ps2.stdout.replace(/\n/g, " ")}`);

    // ---------- C5: rollback a V1 ----------
    const rb = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/rollback`));
    const estRb = await esperar(appId, ["RUNNING", "FAILED"]);
    const psRb = await ssh("docker ps --format '{{.Image}}'");
    caso("C5", "rollback Compose V2 -> V1", rb.status === "COMPLETED" && estRb.status === "RUNNING" && psRb.stdout.includes("nginx:alpine"),
        `cmd=${rb.status} estado=${estRb.status} ${psRb.stdout.replace(/\n/g, " ")}`);

    // ---------- C6: rollback sin version anterior ----------
    const nombreBad = `labrb${Date.now().toString().slice(-6)}`;
    const creadaBad = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreBad, sourceType: "COMPOSE", source: COMPOSE_V1
    });
    const appBad = creadaBad.json?.application?.id;
    await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appBad}/deploy`));
    const rbBad = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appBad}/actions/rollback`));
    const estBad = await esperar(appBad, ["RUNNING", "FAILED"], 300000);
    const mensaje = JSON.stringify(rbBad.command?.result || rbBad.command?.error || rbBad.raw || "");
    caso("C6", "rollback sin version previa falla de forma explicita",
        rbBad.status === "FAILED" && /anterior/i.test(mensaje + JSON.stringify(rbBad.raw || "")),
        `cmd=${rbBad.status} estado=${estBad.status}`);

    // ---------- C7: healthcheck fallido no tumba la version sana ----------
    const nombreHc = `labhc${Date.now().toString().slice(-6)}`;
    const creadaHc = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombreHc, sourceType: "IMAGE", source: "nginx:alpine", internalPort: 80,
        healthcheck: "wget -q -O /dev/null http://127.0.0.1/"
    });
    const appHc = creadaHc.json?.application?.id;
    const depHc = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appHc}/deploy`));
    const estHc = await esperar(appHc, ["RUNNING"]);
    caso("C7a", "desplegar version sana con healthcheck", depHc.status === "COMPLETED" && estHc.ok, estHc.status);

    await psql(`UPDATE applications SET healthcheck = 'exit 1' WHERE id = ${Number(appHc)};`);
    const depHc2 = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appHc}/deploy`));
    const psHc = await ssh(`docker ps --format '{{.Names}} {{.Image}}'`);
    const sigue = psHc.stdout.includes(`serverhub-${nombreHc}`);
    caso("C7b", "healthcheck fallido no tumba la version sana",
        depHc2.status === "FAILED" && sigue, `cmd=${depHc2.status} contenedor=${sigue}`);

    // ---------- C8: Compose invalido ----------
    const invalido = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: `labinv${Date.now().toString().slice(-6)}`, sourceType: "COMPOSE", source: "esto no es yaml"
    });
    caso("C8a", "Compose invalido rechazado al crear", invalido.status === 400, invalido.text.slice(0, 160));

    await psql(`UPDATE applications SET source = 'servicios: roto' WHERE id = ${Number(appId)};`);
    const depInv = await correr(await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`));
    caso("C8b", "Compose invalido falla en el agente sin exito falso", depInv.status === "FAILED", depInv.status);

    // La fuente invalida se publico por psql (desviacion de laboratorio): se
    // restaura para que la limpieza pueda eliminar la app por la API.
    await psql(`UPDATE applications SET source = $q$${COMPOSE_V1}$q$ WHERE id = ${Number(appId)};`);

    final();

    function final() {
        const ok = resultados.every((r) => r.ok);
        fs.writeFileSync(path.join(logDir, `compose-${label}.log`), log.join("\n\n"));
        fs.writeFileSync(path.join(logDir, `compose-${label}.json`), JSON.stringify(resultados, null, 2));
        console.log(`\nRESULTADO COMPOSE: ${ok ? "PASS" : "FAIL"} (${resultados.filter((r) => r.ok).length}/${resultados.length})`);
        process.exit(ok ? 0 : 1);
    }
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
