/* Comprueba que las llamadas que usa el harness responden sin colgarse. */
const { Api, readState } = require("./lib");

(async () => {
    const state = readState(process.argv[2] || "ubuntu");
    const api = new Api();
    const t0 = Date.now();
    const login = await api.login(state.email, state.password);
    console.log("login", login.status, Date.now() - t0, "ms");
    const adm = await api.adminSession(state.serverId, state.adminPassword);
    console.log("admin", adm.status, Date.now() - t0, "ms");
    const apps = await api.admin("GET", `/api/server/${state.serverId}/apps`);
    console.log("apps", apps.status, Date.now() - t0, "ms", apps.text.slice(0, 120));
    const cmd = await api.command(state.serverId, 651);
    console.log("cmd", cmd.status, Date.now() - t0, "ms", JSON.stringify(cmd.json?.command?.status));
    const eventos = await api.commandEvents(state.serverId, 651);
    console.log("eventos", eventos.status, Date.now() - t0, "ms", eventos.text.length);
})();
