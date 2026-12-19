/*
 * Re-registra el agente de un servidor de laboratorio cuando la VM pierde
 * sus credenciales (p. ej. tras un upgrade del sistema).
 *
 * 1) Borra la fila del agente muerto (FK ON DELETE CASCADE).
 * 2) Emite una clave de registro nueva por la API.
 * 3) Actualiza state-<label>.json con el comando de instalacion.
 *
 * Uso: node re-register.js --label fedora
 */
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { Api, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

const PSQL = "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe";

function psql(sql) {
    return new Promise((resolve) => {
        execFile(PSQL, ["-h", "localhost", "-U", "postgres", "-d", "serverhub", "-t", "-c", sql],
            { env: { ...process.env, PGPASSWORD: "ServerHub2026!" } },
            (err, stdout, stderr) => resolve({ code: err ? -1 : 0, stdout: stdout.trim(), stderr: stderr.trim() }));
    });
}

(async () => {
    const label = arg("label", "fedora");
    const statePath = path.join(__dirname, `state-${label}.json`);
    const state = readState(label);

    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login ${login.status}`);

    const borrado = await psql(`DELETE FROM agents WHERE server_id = ${Number(state.serverId)} RETURNING id;`);
    console.log("agente borrado:", borrado.code, borrado.stdout || borrado.stderr);

    const keyRes = await api.req("POST", "/api/registration-keys", { serverId: state.serverId });
    console.log("clave:", keyRes.status, keyRes.text.slice(0, 220));
    if (keyRes.status !== 201) throw new Error(`clave fallo: ${keyRes.status}`);

    const key = keyRes.json.key.registration_key;
    state.registrationKey = key;
    state.installCommand =
        `curl -fsSL ${state.apiGuest}/api/agent/install.sh | sudo bash -s -- ` +
        `--api-url ${state.apiGuest} --registration-key ${key}`;
    fs.writeFileSync(statePath, JSON.stringify(state, null, 4));
    console.log("clave nueva:", key);
    console.log("state actualizado");
})();
