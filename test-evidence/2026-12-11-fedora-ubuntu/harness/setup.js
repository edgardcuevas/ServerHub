/*
 * Paso 0 de la campana: usuario de laboratorio, servidor, clave de registro
 * y sesion administrativa. Guarda todo en state-<label>.json.
 *
 * Uso: node setup.js --label ubuntu [--email correo] [--server "Nombre"]
 *                    [--admin-pass Clave] [--api-guest http://10.0.2.2:3000]
 */
const fs = require("fs");
const path = require("path");
const { Api, newId } = require("./lib");

function arg(name, def = null) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : def;
}

async function main() {
    const label = arg("label", "ubuntu");
    const email = arg("email", `${newId(`${label}.lab`)}@serverhub.test`);
    const password = arg("password", "LabPass12345a");
    const serverName = arg("server", `${label} VM (pruebas reales)`);
    const adminPassword = arg("admin-pass", "AdminLab2026!");
    const apiGuest = arg("api-guest", "http://10.0.2.2:3000");
    const statePath = path.join(__dirname, `state-${label}.json`);

    const api = new Api();

    const reg = await api.register(label === "ubuntu" ? "Ubuntu Lab" : "Fedora Lab", email, password);
    console.log("registro:", reg.status, reg.text.slice(0, 200));
    if (reg.status !== 204 && reg.status !== 201 && reg.status !== 200) {
        throw new Error(`registro fallo: ${reg.status} ${reg.text}`);
    }

    const login = await api.login(email, password);
    console.log("login:", login.status, login.text.slice(0, 160));
    if (login.status !== 200) {
        throw new Error(`login fallo: ${login.status} ${login.text}`);
    }

    const created = await api.req("POST", "/api/server", {
        name: serverName,
        description: `VM ${label}, VirtualBox NAT, campana de pruebas reales`,
        adminPassword
    });
    console.log("servidor:", created.status, created.text.slice(0, 300));
    if (created.status !== 201) {
        throw new Error(`crear servidor fallo: ${created.status} ${created.text}`);
    }
    const server = created.json.server;

    const keyRes = await api.req("POST", "/api/registration-keys", { serverId: server.id });
    console.log("clave:", keyRes.status, keyRes.text.slice(0, 300));
    if (keyRes.status !== 201) {
        throw new Error(`clave de registro fallo: ${keyRes.status} ${keyRes.text}`);
    }
    const key = keyRes.json.key.registration_key;

    const session = await api.adminSession(server.id, adminPassword);
    console.log("admin-session:", session.status, session.text.slice(0, 160));
    if (session.status !== 200) {
        throw new Error(`sesion administrativa fallo: ${session.status} ${session.text}`);
    }

    const state = {
        label,
        email,
        password,
        adminPassword,
        serverId: server.id,
        serverName,
        registrationKey: key,
        apiGuest,
        installCommand:
            `curl -fsSL ${apiGuest}/api/agent/install.sh | sudo bash -s -- ` +
            `--api-url ${apiGuest} --registration-key ${key}`,
        createdAt: new Date().toISOString()
    };
    fs.writeFileSync(statePath, JSON.stringify(state, null, 4));
    console.log(JSON.stringify(state, null, 4));
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
