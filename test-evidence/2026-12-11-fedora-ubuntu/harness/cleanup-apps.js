/* Elimina las aplicaciones de laboratorio que quedaron de fases anteriores. */
const { Api, readState, waitCommand } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

(async () => {
    const label =
        arg("label") ||
        (process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "ubuntu");
    const state = readState(label);
    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login ${login.status}`);
    await api.adminSession(state.serverId, state.adminPassword);

    const lista = await api.admin("GET", `/api/server/${state.serverId}/apps`);
    const apps = lista.json?.applications || [];
    if (!apps.length) {
        console.log("sin aplicaciones");
        return;
    }

    for (const app of apps) {
        const r = await api.admin(
            "POST",
            `/api/server/${state.serverId}/apps/${app.id}/actions/remove`
        );
        console.log(`remove ${app.id} ${app.name}: ${r.status} ${r.text.slice(0, 120)}`);
        if (r.json?.commandId) {
            const fin = await waitCommand(api, state.serverId, r.json.commandId, { timeout: 600000 });
            console.log(`  comando ${r.json.commandId}: ${fin.status}`);
        }
    }
})();
