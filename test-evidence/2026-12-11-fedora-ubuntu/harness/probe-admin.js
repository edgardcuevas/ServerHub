/* Comprueba el flujo login -> admin-session -> GET/POST con X-Admin-Session. */
const { Api, readState } = require("./lib");

(async () => {
    const state = readState("ubuntu");
    const api = new Api();
    const login = await api.login(state.email, state.password);
    console.log("login", login.status, login.text.slice(0, 160));

    const adm = await api.adminSession(state.serverId, state.adminPassword);
    console.log("adminSession", adm.status, adm.text.slice(0, 200));
    console.log("token len", api.adminToken && api.adminToken.length);

    const apps = await api.admin("GET", `/api/server/${state.serverId}/apps`);
    console.log("GET apps", apps.status, apps.text.slice(0, 200));

    const adm2 = await api.adminSession(state.serverId, state.adminPassword);
    console.log("adminSession2", adm2.status, adm2.text.slice(0, 160));

    const apps2 = await api.admin("GET", `/api/server/${state.serverId}/apps`);
    console.log("GET apps2", apps2.status, apps2.text.slice(0, 200));

    const prep = await api.admin("GET", `/api/server/${state.serverId}/preparation`);
    console.log("GET prep", prep.status, prep.text.slice(0, 160));
})();
