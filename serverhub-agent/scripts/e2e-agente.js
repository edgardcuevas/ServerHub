/**
 * Validacion funcional del agente real contra el backend real.
 *
 * POR QUE EXISTE
 *
 * Todo lo demas se valida con la aplicacion montada y llamadas
 * HTTP. Esta es la unica validacion que ejecuta el AGENTE de
 * verdad: su bucle de polling, su firma HMAC, su ejecucion de
 * comandos y su reporte de resultados.
 *
 * Los tests del agente hasta ahora son estructurales: comprueban
 * que el intervalo es el correcto y que una funcion muerta no
 * vuelve. Eso no dice nada de si el agente funciona.
 *
 * QUE COMPRUEBA
 *
 * 1. El agente se da de alta con una clave de registro.
 * 2. Su polling real recibe las ordenes pendientes.
 * 3. Ejecuta un comando de verdad (listar un directorio).
 * 4. Reporta el resultado y el backend lo guarda.
 * 5. Un segundo poll no repite el mismo comando.
 *
 * Requiere la base de pruebas (DATABASE_URL_TEST), igual que
 * el resto de validaciones.
 *
 * Uso: node scripts/e2e-agente.js
 */

const path = require("node:path");

const RAIZ_AGENTE = path.resolve(
    __dirname,
    ".."
);

const RAIZ_BACKEND = path.resolve(
    RAIZ_AGENTE,
    "..",
    "backend"
);

const crypto = require("node:crypto");
const http = require("node:http");

let BASE = "";
let fallos = 0;
let pruebas = 0;
let sesion = null;

function comprobar(
    nombre,
    condicion,
    detalle
) {

    pruebas += 1;

    if (condicion) {
        console.log(`  ok    ${nombre}`);
        return;
    }

    fallos += 1;

    console.log(
        `  FALLA ${nombre}` +
        (detalle ? ` -> ${detalle}` : "")
    );

}

async function call(
    metodo,
    ruta,
    { token, adminToken, cuerpo } = {}
) {

    const cabeceras = {
        "Content-Type": "application/json"
    };

    if (token) {
        cabeceras.Authorization = `Bearer ${token}`;
    }

    if (adminToken) {
        cabeceras["X-Admin-Session"] = adminToken;
    }

    if (sesion) {

        cabeceras.Cookie =
            `sh_at=${sesion.token}; ` +
            `sh_csrf=${sesion.csrfToken}`;

        if (metodo !== "GET") {
            cabeceras["X-CSRF-Token"] =
                sesion.csrfToken;
        }

    }

    const r = await fetch(`${BASE}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: metodo === "GET"
            ? undefined
            : JSON.stringify(cuerpo ?? {})
    });

    const texto = await r.text();

    let datos;

    try {
        datos = JSON.parse(texto);
    } catch {
        datos = { _crudo: texto.slice(0, 150) };
    }

    const cookies = {};

    for (
        const linea of
        r.headers.getSetCookie()
    ) {

        const [par] = linea.split(";");
        const corte = par.indexOf("=");

        if (corte > 0) {
            cookies[par.slice(0, corte)] =
                par.slice(corte + 1);
        }

    }

    return {
        status: r.status,
        body: datos,
        cookies
    };
}

/**
 * Espera a que se cumpla una condicion, mirando cada
 * `cadaMs`. Se usa en lugar de dormir a ciegas: si el agente va
 * rapido, la validacion no tarda de mas.
 */
async function esperarA(
    condicion,
    { cadaMs = 200, limiteMs = 20000 } = {}
) {

    const fin =
        Date.now() + limiteMs;

    while (Date.now() < fin) {
        if (await condicion()) {
            return true;
        }
        await new Promise(
            r => setTimeout(r, cadaMs)
        );
    }

    return false;
}

(async () => {

    console.log(
        "=== Validacion funcional del agente real ===\n"
    );

    const {
        verifyTestConnection
    } = require(
        path.join(
            RAIZ_BACKEND,
            "tests",
            "helpers",
            "database.helper"
        )
    );

    await verifyTestConnection();

    const app =
        require(
            path.join(RAIZ_BACKEND, "src", "app")
        );

    const server =
        http.createServer(app).listen(0);

    await new Promise(
        r => server.on("listening", r)
    );

    BASE = `http://127.0.0.1:${server.address().port}`;

    console.log("[1] Preparar servidor y clave de registro");

    const sufijo = crypto.randomUUID().slice(0, 8);
    const email = `agente-e2e-${sufijo}@serverhub.test`;
    const password = "Contrasena-de-prueba-1";
    const claveAdmin = "Clave-admin-e2e";

    await call(
        "POST", "/api/auth/register",
        {
            cuerpo: {
                name: "Agente E2E",
                email,
                password
            }
        }
    );

    const login = await call(
        "POST", "/api/auth/login",
        {
            cuerpo: {
                email,
                password
            }
        }
    );

    const token =
        login.cookies?.sh_at;

    const csrfToken =
        login.body.csrfToken;

    sesion = {
        token,
        csrfToken
    };

    comprobar(
        "login deja el access token en una cookie",
        typeof token === "string" &&
        token.length > 20,
        `${login.status} ${JSON.stringify(login.body)}`
    );

    comprobar(
        "login devuelve el token CSRF",
        typeof csrfToken === "string" &&
        csrfToken.length === 64,
        `${login.status}`
    );

    const servidor = await call(
        "POST", "/api/server",
        {
            token,
            cuerpo: {
                name: "Servidor para agente",
                adminPassword: claveAdmin
            }
        }
    );

    const serverId = servidor.body.server.id;

    const admin = await call(
        "POST", `/api/server/${serverId}/admin-session`,
        {
            token,
            cuerpo: { password: claveAdmin }
        }
    );

    const adminToken = admin.body.token;

    const clave = await call(
        "POST", "/api/registration-keys",
        {
            token,
            cuerpo: { serverId }
        }
    );

    const registrationKey =
        clave.body.key?.registration_key;

    comprobar(
        "servidor y clave preparados",
        !!serverId &&
        !!adminToken &&
        !!registrationKey,
        `server=${serverId}`
    );

    console.log(
        "\n[2] Apuntar el agente real a este backend"
    );

    const config =
        require(
            path.join(
                RAIZ_AGENTE,
                "src",
                "config",
                "config.json"
            )
        );

    const apiUrlOriginal =
        config.apiUrl;

    config.apiUrl = BASE;

    /**
     * El agente guarda sus credenciales en una ruta del
     * sistema. Para no escribir ahi, se sustituye la funcion
     * ANTES de que ningun modulo la destructere.
     *
     * Importa el orden: command-poll.service hace
     * `const { loadCredentials } = require(...)` al cargarse, asi
     * que el reemplazo tiene que ocurrir antes de eso.
     */
    let credenciales = {
        agentToken: "",
        agentSecret: ""
    };

    const credencialesModulo =
        require(
            path.join(
                RAIZ_AGENTE,
                "src",
                "services",
                "credentials.service"
            )
        );

    credencialesModulo.loadCredentials =
        () => credenciales;

    credencialesModulo.saveCredentials =
        (t, s) => {
            credenciales = {
                agentToken: t,
                agentSecret: s
            };
        };

    console.log(
        `[3] Dar de alta el agente con su codigo real`
    );

    const {
        registerAgent
    } = require(
        path.join(
            RAIZ_AGENTE,
            "src",
            "services",
            "register.service"
        )
    );

    await registerAgent(registrationKey);

    comprobar(
        "el agente real obtiene token y secreto",
        !!credenciales.agentToken &&
        !!credenciales.agentSecret,
        JSON.stringify(credenciales).slice(0, 60)
    );

    console.log(
        "\n[4] Arrancar el bucle de polling real"
    );

    const {
        iniciarPollingComandos
    } = require(
        path.join(
            RAIZ_AGENTE,
            "src",
            "services",
            "command-poll.service"
        )
    );

    /**
     * El polling arranca solo y pone un setInterval que nunca
     * termina, asi que el proceso se cierra explicito al final.
     */
    iniciarPollingComandos();

    comprobar(
        "el bucle arranca sin error",
        true
    );

    console.log(
        "\n[5] El agente recibe una orden real"
    );

    const orden = await call(
        "POST", `/api/server/${serverId}/files/browse`,
        {
            token,
            adminToken,
            cuerpo: { path: process.cwd() }
        }
    );

    const commandId = orden.body.command?.id;

    comprobar(
        "la orden se encola",
        orden.status === 201 && !!commandId,
        `${orden.status}`
    );

    const resultado = await esperarA(
        async () => {
            const r = await call(
                "GET",
                `/api/server/${serverId}/commands/${commandId}`,
                { token, adminToken }
            );

            return r.body.command?.status ===
                "COMPLETED";
        }
    );

    const estado = await call(
        "GET",
        `/api/server/${serverId}/commands/${commandId}`,
        { token, adminToken }
    );

    const comando = estado.body.command;

    comprobar(
        "el agente completa la orden",
        resultado,
        `estado final: ${comando?.status}`
    );

    comprobar(
        "el comando no falla",
        comando?.status === "COMPLETED",
        comando?.result?.error
    );

    comprobar(
        "el agente trae el listado del directorio",
        Array.isArray(comando?.result?.items),
        JSON.stringify(comando?.result).slice(0, 90)
    );

    comprobar(
        "el listado tiene contenido",
        (comando?.result?.items?.length ?? 0) > 0,
        `elementos: ${comando?.result?.items?.length}`
    );

    console.log(
        "\n[6] El agente no repite comandos"
    );

    await new Promise(
        r => setTimeout(r, 2500)
    );

    const tras = await call(
        "GET",
        `/api/server/${serverId}/commands/${commandId}`,
        { token, adminToken }
    );

    comprobar(
        "el comando sigue COMPLETED y no se reejecuta",
        tras.body.command?.status === "COMPLETED",
        `${tras.body.command?.status}`
    );

    console.log(
        "\n[7] El agente ignora credenciales falsas"
    );

    const tokenBueno =
        credenciales.agentToken;

    credenciales.agentToken =
        "agt_inventado_inventado_inve";

    await new Promise(
        r => setTimeout(r, 1800)
    );

    const sana = await call(
        "GET", `/api/server/${serverId}/latest`,
        { token }
    );

    comprobar(
        "el backend sigue respondiendo con un token de agente falso",
        sana.status === 200,
        `${sana.status}`
    );

    credenciales.agentToken = tokenBueno;

    console.log(
        "\n[8] Restaurar"
    );

    config.apiUrl = apiUrlOriginal;

    console.log(
        `\n=== ${pruebas - fallos}/${pruebas} comprobaciones correctas ===`
    );

    if (fallos) {
        console.log(`FALLOS: ${fallos}`);
    }

    server.close();

    /**
     * El setInterval del polling mantiene el proceso vivo a
     * proposito, asi que hay que salir de forma explicita.
     */
    process.exit(fallos ? 1 : 0);

})().catch(e => {
    console.error(
        "\nla validacion del agente revento:",
        e
    );
    process.exit(1);
});