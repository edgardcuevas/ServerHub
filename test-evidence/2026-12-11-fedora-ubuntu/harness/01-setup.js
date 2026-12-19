/*
 * Fase 6 (Fedora) - paso 1: usuario de laboratorio, servidor y clave de
 * registro. Deja el comando de instalacion listo en state.json.
 */
const fs = require("fs");
const path = require("path");
const { Api, newId } = require("./lib");

const STATE = path.join(__dirname, "state.json");
const API_GUEST = "http://10.0.2.2:3000";

async function main() {
    const api = new Api();
    const email = process.env.SH_EMAIL || `${newId("fedora.lab")}@serverhub.test`;
    const password = "LabPass12345a";
    const reg = await api.register("Fedora Lab", email, password);
    if (reg.status !== 201) {
        throw new Error(`registro fallo: ${reg.status} ${reg.text}`);
    }
    const login = await api.login(email, password);
    if (login.status !== 200) {
        throw new Error(`login fallo: ${login.status} ${login.text}`);
    }

    const serverName = process.env.SH_SERVER_NAME || "Fedora Server 45 (VM VirtualBox)";
    const adminPassword = "AdminFedora2026!";
    const created = await api.req("POST", "/api/server", {
        name: serverName,
        description: "VM Fedora Server 45, VirtualBox NAT, pruebas reales fases 6-7",
        adminPassword
    });
    if (created.status !== 201) {
        throw new Error(`crear servidor fallo: ${created.status} ${created.text}`);
    }
    const server = created.json.server;

    const keyRes = await api.req("POST", "/api/registration-keys", { serverId: server.id });
    if (keyRes.status !== 201) {
        throw new Error(`clave de registro fallo: ${keyRes.status} ${keyRes.text}`);
    }
    const key = keyRes.json.key.registration_key;

    const state = {
        email,
        password,
        adminPassword,
        serverId: server.id,
        serverName,
        registrationKey: key,
        apiGuest: API_GUEST,
        installCommand:
            `curl -fsSL ${API_GUEST}/api/agent/install.sh | sudo bash -s -- ` +
            `--api-url ${API_GUEST} --registration-key ${key}`,
        createdAt: new Date().toISOString()
    };
    fs.writeFileSync(STATE, JSON.stringify(state, null, 4));
    console.log(JSON.stringify(state, null, 4));
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
