/*
 * Actualiza el agente por el flujo del panel (agent_updates):
 * POST /api/server/:id/agent/update y seguimiento hasta que vuelva online
 * con la version nueva.
 */
const { Api, waitFor, readState } = require("./lib");

async function main() {
    const state = readState(process.argv[2] || "ubuntu");
    const api = new Api();
    const login = await api.login(state.email, state.password);
    if (login.status !== 200) throw new Error(`login ${login.status}`);
    const adm = await api.adminSession(state.serverId, state.adminPassword);
    if (adm.status !== 200) throw new Error(`admin ${adm.status}`);

    const version = process.argv[3];
    if (!version) throw new Error("uso: node update-agent.js <label> <version>");

    const antes = await api.admin("GET", `/api/server/${state.serverId}/agent`);
    console.log("agente antes:", antes.status, antes.text.slice(0, 200));

    const pedido = await api.admin("POST", `/api/server/${state.serverId}/agent/update`, { version });
    console.log("update:", pedido.status, pedido.text.slice(0, 300));

    const fin = await waitFor(async () => {
        const r = await api.admin("GET", `/api/server/${state.serverId}/agent`);
        const a = r.json?.agent;
        return { ok: a?.version === version && a?.connectionStatus === "online", version: a?.version, estado: a?.connectionStatus };
    }, { timeout: 900000, interval: 10000, label: "agente actualizado" });

    console.log("resultado:", JSON.stringify(fin));
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
