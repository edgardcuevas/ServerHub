/*
 * Fase 2 / Fase 7: ciclo de vida de una aplicacion desde imagen publica,
 * logs, historial, variables de entorno y volumenes nombrados.
 *
 * Uso: node apps.js --label ubuntu --port 2222 --pass LabPass2026A1
 */
const fs = require("fs");
const path = require("path");
const { Api, sshSudo, waitFor, waitCommand, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

const ESTADOS_OK = ["RUNNING", "STOPPED", "FAILED"];

async function estadoApp(api, serverId, appId) {
    const r = await api.admin("GET", `/api/server/${serverId}/apps`);
    const apps = r.json?.applications || [];
    return apps.find((a) => String(a.id) === String(appId)) || null;
}

async function esperarEstado(api, serverId, appId, objetivo, timeout = 900000) {
    const lista = Array.isArray(objetivo) ? objetivo : [objetivo];
    return waitFor(async () => {
        const app = await estadoApp(api, serverId, appId);
        return { ok: lista.includes(app?.status), app, status: app?.status };
    }, { timeout, interval: 8000, label: `app ${appId} -> ${lista.join("/")}` });
}

async function main() {
    const label = arg("label", "ubuntu");
    const port = Number(arg("port", "2222"));
    const user = arg("user", "edgard");
    const pass = arg("pass", "LabPass2026A1");
    const state = readState(label);
    const logDir = path.join(__dirname, "..", "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const log = [`# Fase aplicaciones (${label}) ${new Date().toISOString()}`];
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
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login fallo: ${login.status}`);
    const adm = await api.adminSession(state.serverId, state.adminPassword);
    if (adm.status !== 200) throw new Error(`admin session fallo: ${adm.status}`);

    const nombre = `labimg${Date.now().toString().slice(-6)}`;
    const contenedor = `serverhub-${nombre}`;
    // Los endpoints asincronos pueden responder 201 o 202 segun el controlador;
    // lo que importa es que devuelvan commandId.
    const lanzado = (r) => r.status >= 200 && r.status < 300 && Boolean(r.json?.commandId);

    // ---- A1: crear + desplegar imagen publica ----
    const creada = await api.admin("POST", `/api/server/${state.serverId}/apps`, {
        name: nombre,
        sourceType: "IMAGE",
        source: "nginx:alpine",
        internalPort: 80
    });
    caso("A1a", "crear aplicacion IMAGE", creada.status === 201, creada.text.slice(0, 200));
    if (creada.status !== 201) { final(); return; }
    const appId = creada.json.application.id;

    const despliegue = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`);
    caso("A1b", "desplegar aplicacion IMAGE", lanzado(despliegue), `${despliegue.status} ${despliegue.text.slice(0, 160)}`);
    const cmdDeploy = despliegue.json?.commandId;
    if (cmdDeploy) {
        const fin = await waitCommand(api, state.serverId, cmdDeploy, { timeout: 1800000 });
        log.push(`## comando deploy ${cmdDeploy}\n${JSON.stringify(fin, null, 2)}`);
        console.log("deploy comando:", fin.status);
    }
    const enMarcha = await esperarEstado(api, state.serverId, appId, "RUNNING");
    caso("A1c", "aplicacion queda RUNNING", enMarcha.ok, enMarcha.status);

    const ps1 = await ssh(`docker ps --format '{{.Names}}'`);
    caso("A1d", "contenedor real presente", ps1.stdout.includes(contenedor), ps1.stdout.trim());

    // ---- A2: logs + historial de despliegues ----
    const logsCmd = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/logs`);
    let logTexto = "";
    if (logsCmd.status === 202) {
        const fin = await waitCommand(api, state.serverId, logsCmd.json.commandId, { timeout: 600000 });
        logTexto = JSON.stringify(fin.command?.result || {});
        log.push(`## logs ${logsCmd.json.commandId}\n${logTexto}`);
        caso("A2a", "comando de logs completa", fin.status === "COMPLETED", fin.status);
    } else {
        caso("A2a", "comando de logs aceptado", false, logsCmd.status);
    }
    const hist = await api.admin("GET", `/api/server/${state.serverId}/apps/${appId}/deployments`);
    const total = hist.json?.deployments?.length || 0;
    caso("A2b", "historial de despliegues guardado", hist.status === 200 && total >= 1, `deployments=${total}`);

    // ---- A3/A4/A5: stop, start, restart ----
    const stop = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/stop`);
    if (stop.status === 202) await waitCommand(api, state.serverId, stop.json.commandId, { timeout: 600000 });
    const parada = await esperarEstado(api, state.serverId, appId, "STOPPED");
    const ps2 = await ssh(`docker ps --format '{{.Names}}'`);
    caso("A3", "parar desde el panel", parada.ok && !ps2.stdout.includes(contenedor), `estado=${parada.status} contenedor=${ps2.stdout.includes(contenedor)}`);

    const start = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/start`);
    if (start.status === 202) await waitCommand(api, state.serverId, start.json.commandId, { timeout: 600000 });
    const arrancada = await esperarEstado(api, state.serverId, appId, "RUNNING");
    caso("A4", "iniciar desde el panel", arrancada.ok, arrancada.status);

    const restart = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/restart`);
    if (restart.status === 202) await waitCommand(api, state.serverId, restart.json.commandId, { timeout: 600000 });
    const reiniciada = await esperarEstado(api, state.serverId, appId, "RUNNING");
    caso("A5", "reiniciar y volver a RUNNING", reiniciada.ok, reiniciada.status);

    // ---- A6: variables de entorno ----
    const envPut = await api.admin("PUT", `/api/server/${state.serverId}/apps/${appId}/env`, {
        env: { LAB_FLAG: "valor-de-prueba", OTRA: "dos" }
    });
    caso("A6a", "guardar variables de entorno", envPut.status === 200, envPut.text.slice(0, 200));
    const redespliegue = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`);
    if (redespliegue.json?.commandId) await waitCommand(api, state.serverId, redespliegue.json.commandId, { timeout: 1800000 });
    const conEnv = await esperarEstado(api, state.serverId, appId, "RUNNING");
    const inspectEnv = await ssh(`docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' ${contenedor}`);
    caso("A6b", "variables dentro del contenedor", conEnv.ok && inspectEnv.stdout.includes("LAB_FLAG=valor-de-prueba"), inspectEnv.stdout.split("\n").filter((l) => l.includes("LAB_FLAG")).join(" "));

    // ---- A7: volumen nombrado y persistencia ----
    const volPut = await api.admin("PUT", `/api/server/${state.serverId}/apps/${appId}/volumes`, {
        volumes: [{ volumeName: `labdata-${nombre}`, containerPath: "/data" }]
    });
    caso("A7a", "guardar volumen nombrado", volPut.status === 200, volPut.text.slice(0, 200));
    const deployVol = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`);
    if (deployVol.json?.commandId) await waitCommand(api, state.serverId, deployVol.json.commandId, { timeout: 1800000 });
    const conVol = await esperarEstado(api, state.serverId, appId, "RUNNING");
    await ssh(`docker exec ${contenedor} sh -c 'echo persistente > /data/keep.txt'`);
    const reDeploy = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`);
    if (reDeploy.json?.commandId) await waitCommand(api, state.serverId, reDeploy.json.commandId, { timeout: 1800000 });
    await esperarEstado(api, state.serverId, appId, "RUNNING");
    const leer = await ssh(`docker exec ${contenedor} cat /data/keep.txt`);
    caso("A7b", "datos sobreviven al redespliegue", conVol.ok && leer.stdout.trim() === "persistente", leer.stdout.trim());

    if (label === "fedora") {
        // Fase 7: con SELinux en Enforcing, Docker debe arrancar con soporte
        // SELinux, confinar el contenedor y etiquetar el volumen nombrado
        // (ya se escribio keep.txt y se leyo tras el redespliegue).
        const enforcing = await ssh("getenforce");
        const seguridad = await ssh("docker info --format '{{json .SecurityOptions}}'");
        const contexto = await ssh(`docker exec ${contenedor} sh -c 'cat /proc/self/attr/current'`);
        const montaje = await ssh(`docker volume inspect -f '{{.Mountpoint}}' labdata-${nombre}`);
        const puntoMontaje = montaje.stdout.trim().split(/\r?\n/).pop().trim();
        const etiquetaHost = puntoMontaje
            ? await ssh(`ls -Zd ${puntoMontaje}`)
            : { stdout: "" };
        const contextoTexto = contexto.stdout.replace(/\u0000/g, "").trim();
        caso("A7c", "SELinux Enforcing y volumen etiquetado y accesible",
            enforcing.stdout.trim() === "Enforcing" &&
                /selinux/i.test(seguridad.stdout) &&
                contextoTexto.includes("container_t") &&
                etiquetaHost.stdout.includes("container_file_t") &&
                leer.stdout.trim() === "persistente",
            `getenforce=${enforcing.stdout.trim()} security=${seguridad.stdout.trim()} contenedor=${contextoTexto} host=${etiquetaHost.stdout.trim()} lectura=${leer.stdout.trim()}`);
    }

    // ---- A8: reemplazo completo (quitar variable y volumen) ----
    const envVacio = await api.admin("PUT", `/api/server/${state.serverId}/apps/${appId}/env`, { env: {} });
    const volVacio = await api.admin("PUT", `/api/server/${state.serverId}/apps/${appId}/volumes`, { volumes: [] });
    const deployFinal = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/deploy`);
    if (deployFinal.json?.commandId) await waitCommand(api, state.serverId, deployFinal.json.commandId, { timeout: 1800000 });
    const finalEstado = await esperarEstado(api, state.serverId, appId, "RUNNING");
    const envFinal = await ssh(`docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' ${contenedor}`);
    const mounts = await ssh(`docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' ${contenedor}`);
    caso("A8", "quitar variable y volumen se aplica",
        envVacio.status === 200 && volVacio.status === 200 && finalEstado.ok &&
        !envFinal.stdout.includes("LAB_FLAG=") && !mounts.stdout.includes("/data"),
        `estado=${finalEstado.status} env=${envFinal.stdout.includes("LAB_FLAG=")} mount=${mounts.stdout.includes("/data")}`);

    // ---- A9: eliminar ----
    const borrar = await api.admin("POST", `/api/server/${state.serverId}/apps/${appId}/actions/remove`);
    if (borrar.status === 202) await waitCommand(api, state.serverId, borrar.json.commandId, { timeout: 600000 });
    const psFinal = await ssh(`docker ps -a --format '{{.Names}}'`);
    caso("A9", "eliminar aplicacion", borrar.status === 202 && !psFinal.stdout.includes(contenedor), `status=${borrar.status}`);

    final();

    function final() {
        const ok = resultados.every((r) => r.ok);
        fs.writeFileSync(path.join(logDir, `apps-${label}.log`), log.join("\n\n"));
        fs.writeFileSync(path.join(logDir, `apps-${label}.json`), JSON.stringify(resultados, null, 2));
        console.log(`\nRESULTADO APLICACIONES: ${ok ? "PASS" : "FAIL"} (${resultados.filter((r) => r.ok).length}/${resultados.length})`);
        process.exit(ok ? 0 : 1);
    }
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
