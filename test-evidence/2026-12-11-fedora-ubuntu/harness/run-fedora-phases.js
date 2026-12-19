/*
 * Encadena las fases de aplicaciones y Compose en la VM indicada, limpiando
 * entre fases para no mezclar contenedores. No lanza la preparacion: esa debe
 * estar COMPLETED antes (la cadena comprueba el estado y aborta si no).
 *
 * Uso: node run-fedora-phases.js --label fedora --port 2223 --pass edgard8391
 */
const { spawnSync } = require("child_process");
const { Api, readState } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

const label = arg("label", "fedora");
const port = arg("port", "2223");
const pass = arg("pass", "edgard8391");

function correr(script, extra = []) {
    const args = [script, "--label", label, "--port", port, "--pass", pass, ...extra];
    console.log(`\n===== ${args.join(" ")} =====`);
    const r = spawnSync(process.execPath, args, { stdio: "inherit" });
    console.log(`===== ${script} exit=${r.status} =====`);
    return r.status;
}

(async () => {
    const state = readState(label);
    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login ${login.status}`);
    await api.adminSession(state.serverId, state.adminPassword);
    const prep = await api.admin("GET", `/api/server/${state.serverId}/preparation`);
    if (prep.json?.preparation?.status !== "COMPLETED") {
        throw new Error(`preparacion no completada: ${prep.json?.preparation?.status}`);
    }

    const apps = correr("apps.js");
    correr("cleanup-apps.js");
    const compose = correr("compose.js");
    correr("cleanup-apps.js");

    console.log(`\nRESUMEN: apps=${apps === 0 ? "PASS" : "FAIL"} compose=${compose === 0 ? "PASS" : "FAIL"}`);
    process.exit(apps === 0 && compose === 0 ? 0 : 1);
})().catch((e) => {
    console.error("ERROR:", e.message);
    process.exit(1);
});
