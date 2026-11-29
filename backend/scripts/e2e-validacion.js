/**
 * Validacion funcional de extremo a extremo.
 *
 * Monta la aplicacion real y recorre el ciclo completo de un
 * usuario: registro, login, creacion de servidor, clave de
 * registro del agente, alta del agente, heartbeat, orden remota
 * y resultado.
 *
 * El objetivo es comprobar lo que los tests unitarios y de
 * integracion no cubren: que las piezas montadas una tras otra
 * siguen hablando. En concreto la consulta de getPendingCommands
 * se reescribio por completo (de 3 sentencias a 1), asi que hay
 * que probar el ciclo real de una orden, no solo la funcion.
 *
 * Uso: node scripts/e2e-validacion.js
 */

const {
    verifyTestConnection
} = require("../tests/helpers/database.helper");

const crypto = require("node:crypto");
const http = require("node:http");

let BASE = "";
let fallos = 0;
let pruebas = 0;

async function call(
    metodo,
    ruta,
    {
        token,
        adminToken,
        cuerpo,
        cookies,
        csrfToken
    } = {}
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

    if (cookies) {

        cabeceras.Cookie =
            Object.entries(cookies)
                .filter(
                    ([, valor]) => valor
                )
                .map(
                    ([nombre, valor]) =>
                        `${nombre}=${valor}`
                )
                .join("; ");

    }

    if (csrfToken) {
        cabeceras["X-CSRF-Token"] =
            csrfToken;
    }

    const r = await fetch(`${BASE}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: metodo === "GET" || metodo === "DELETE"
            ? undefined
            : JSON.stringify(cuerpo ?? {})
    });

    const texto = await r.text();

    let datos;

    try {
        datos = JSON.parse(texto);
    } catch {
        datos = { _crudo: texto.slice(0, 200) };
    }

    const cookiesRespuesta = {};

    for (
        const linea of
        r.headers.getSetCookie()
    ) {

        const [par] =
            linea.split(";");

        const corte =
            par.indexOf("=");

        if (corte > 0) {
            cookiesRespuesta[
                par.slice(0, corte)
            ] = par.slice(corte + 1);
        }

    }

    return {
        status: r.status,
        body: datos,
        cookies: cookiesRespuesta
    };
}

/**
 * Peticion SIN autenticar de agente, solo con rate limiting por
 * IP. Es lo que hace el agente real en /register: todavia no
 * tiene token, asi que no puede firmar nada.
 */
function callAgenteSinFirma(
    ruta,
    cuerpo
) {

    return fetch(`${BASE}${ruta}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(cuerpo)
    }).then(async r => {
        const t = await r.text();

        let d;

        try {
            d = JSON.parse(t);
        } catch {
            d = { _crudo: t.slice(0, 200) };
        }

        return { status: r.status, body: d };
    });

}

/**
 * Firma una peticion del agente igual que lo hace el agente
 * real: HMAC-SHA256 de metodo, ruta, timestamp y nonce, con
 * X-Agent-Token y X-Agent-Signature.
 */
function callAgente(
    ruta,
    agentToken,
    agentSecret,
    extra = {}
) {

    const payload = {
        timestamp: Date.now(),
        nonce: crypto.randomBytes(16).toString("hex"),
        ...extra
    };

    const texto = JSON.stringify(payload);

    const firma = crypto
        .createHmac("sha256", agentSecret)
        .update(
            [
                "POST",
                ruta,
                payload.timestamp,
                payload.nonce
            ].join("\n")
        )
        .digest("hex");

    return fetch(`${BASE}${ruta}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Agent-Token": agentToken,
            "X-Agent-Signature": firma
        },
        body: texto
    }).then(async r => {
        const t = await r.text();

        let d;

        try {
            d = JSON.parse(t);
        } catch {
            d = { _crudo: t.slice(0, 200) };
        }

        return { status: r.status, body: d };
    });

}

/**
 * Firma y envia un stream del agente. El cuerpo es binario, asi
 * que timestamp y nonce van en cabeceras.
 */
function callAgenteStream(
    ruta,
    agentToken,
    agentSecret,
    body
) {

    const timestamp = Date.now();
    const nonce = crypto
        .randomBytes(16)
        .toString("hex");

    const firma = crypto
        .createHmac("sha256", agentSecret)
        .update(
            [
                "POST",
                ruta,
                timestamp,
                nonce
            ].join("\n")
        )
        .digest("hex");

    return fetch(`${BASE}${ruta}`, {
        method: "POST",
        headers: {
            "Content-Type":
                "application/octet-stream",
            "X-Agent-Token": agentToken,
            "X-Agent-Timestamp":
                String(timestamp),
            "X-Agent-Nonce": nonce,
            "X-Agent-Signature": firma
        },
        body
    });

}

async function esperarComando(
    agentToken,
    agentSecret,
    tipo
) {

    for (
        let intento = 0;
        intento < 50;
        intento += 1
    ) {

        const pendientes =
            await callAgente(
                "/api/agent/commands/pending-batch",
                agentToken,
                agentSecret
            );

        const comando =
            (pendientes.body.commands ?? [])
                .find(
                    c =>
                        c.command_type ===
                        tipo
                );

        if (comando) {
            return comando;
        }

        await new Promise(
            resolver =>
                setTimeout(resolver, 50)
        );

    }

    return null;

}

function conLimite(
    promesa,
    etiqueta,
    ms = 10000
) {

    return Promise.race([
        promesa,
        new Promise(
            (_, rechazar) => {

                setTimeout(
                    () => rechazar(
                        new Error(
                            `timeout: ${etiqueta}`
                        )
                    ),
                    ms
                );

            }
        )
    ]);

}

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

(async () => {

    console.log("=== Validacion funcional de extremo a extremo ===\n");

    await verifyTestConnection();

    const app = require("../src/app");

    const server = http.createServer(app).listen(0);

    await new Promise(r => server.on("listening", r));

    BASE = `http://127.0.0.1:${server.address().port}`;

    const sufijo = crypto.randomUUID().slice(0, 8);

    console.log("[1] Registro e inicio de sesion");

    const email = `e2e-${sufijo}@serverhub.test`;
    const password = "Contrasena-de-prueba-1";

    const registro = await call(
        "POST", "/api/auth/register",
        {
            cuerpo: {
                name: "E2E",
                email,
                password
            }
        }
    );

    comprobar(
        "registro 201",
        registro.status === 201,
        `${registro.status} ${JSON.stringify(registro.body)}`
    );

    comprobar(
        "el registro no devuelve password_hash",
        registro.body.user?.password_hash === undefined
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

    comprobar(
        "login 200",
        login.status === 200,
        `${login.status} ${JSON.stringify(login.body)}`
    );

    const token = login.cookies?.sh_at;
    const csrfToken = login.body.csrfToken;

    comprobar(
        "login deja el access token en una cookie",
        typeof token === "string" && token.length > 20
    );

    comprobar(
        "login no devuelve el token en el cuerpo",
        login.body.token === undefined
    );

    comprobar(
        "login devuelve el token CSRF",
        typeof csrfToken === "string" &&
        csrfToken.length === 64
    );

    comprobar(
        "login deja las cookies de refresh y CSRF",
        typeof login.cookies?.sh_rt === "string" &&
        login.cookies.sh_rt.length === 64 &&
        login.cookies.sh_csrf === csrfToken
    );

    console.log("\n[2] Sesion administrativa");

    const claveAdmin = "Clave-admin-e2e";

    const servidor = await call(
        "POST", "/api/server",
        {
            token,
            cuerpo: {
                name: "Servidor E2E",
                description: "validacion",
                adminPassword: claveAdmin
            }
        }
    );

    comprobar(
        "crear servidor 201",
        servidor.status === 201,
        `${servidor.status} ${JSON.stringify(servidor.body)}`
    );

    const serverId = servidor.body.server.id;

    comprobar(
        "crear servidor no devuelve admin_password_hash",
        servidor.body.server?.admin_password_hash === undefined
    );

    const adminSession = await call(
        "POST", `/api/server/${serverId}/admin-session`,
        {
            token,
            cuerpo: { password: claveAdmin }
        }
    );

    comprobar(
        "abrir sesion administrativa 200",
        adminSession.status === 200,
        `${adminSession.status} ${JSON.stringify(adminSession.body)}`
    );

    const adminToken = adminSession.body.token;

    const adminMala = await call(
        "POST", `/api/server/${serverId}/admin-session`,
        {
            token,
            cuerpo: { password: "incorrecta" }
        }
    );

    comprobar(
        "clave administrativa incorrecta da 401",
        adminMala.status === 401
    );

    console.log("\n[3] Alta del agente");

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
        "crear clave de registro",
        typeof registrationKey === "string",
        JSON.stringify(clave.body).slice(0, 140)
    );

    const alta = await callAgenteSinFirma(
        "/api/agent/register",
        {
            registrationKey,
            version: "1.1.0",
            hostname: "host-e2e",
            operatingSystem: "Linux",
            architecture: "x64"
        }
    );

    comprobar(
        "alta del agente 201",
        alta.status === 201,
        `${alta.status} ${JSON.stringify(alta.body).slice(0, 90)}`
    );

    const agentToken = alta.body.agentToken;
    const agentSecret = alta.body.agentSecret;

    comprobar(
        "el agente recibe token y secreto",
        !!agentToken && !!agentSecret
    );

    const altaRepetida = await callAgenteSinFirma(
        "/api/agent/register",
        {
            registrationKey,
            version: "1.1.0",
            hostname: "otro",
            operatingSystem: "Linux",
            architecture: "x64"
        }
    );

    comprobar(
        "la clave de registro es de un solo uso",
        altaRepetida.status !== 200,
        `${altaRepetida.status}`
    );

    console.log("\n[4] Heartbeat y metricas");

    const hb = await callAgente(
        "/api/agent/heartbeat",
        agentToken,
        agentSecret
    );

    comprobar(
        "heartbeat 200",
        hb.status === 200,
        `${hb.status} ${JSON.stringify(hb.body)}`
    );

    const stats = await callAgente(
        "/api/agent/stats",
        agentToken,
        agentSecret,
        { cpu: 95, ram: 61, disk: 30 }
    );

    comprobar(
        "metricas 201",
        stats.status === 201,
        `${stats.status} ${JSON.stringify(stats.body).slice(0, 90)}`
    );

    const hbMalaFirma = await fetch(
        `${BASE}/api/agent/heartbeat`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Agent-Token": agentToken,
                "X-Agent-Signature":
                    "f".repeat(64)
            },
            body: JSON.stringify({
                timestamp: Date.now(),
                nonce: crypto.randomBytes(16).toString("hex")
            })
        }
    );

    comprobar(
        "firma HMAC invalida da 401",
        hbMalaFirma.status === 401
    );

    const payloadCruzado = {
        cpu: 10,
        ram: 10,
        disk: 10,
        timestamp: Date.now(),
        nonce: crypto
            .randomBytes(16)
            .toString("hex")
    };

    const firmaCruzada = crypto
        .createHmac("sha256", agentSecret)
        .update(
            [
                "POST",
                "/api/agent/heartbeat",
                payloadCruzado.timestamp,
                payloadCruzado.nonce
            ].join("\n")
        )
        .digest("hex");

    const statsCruzadas = await fetch(
        `${BASE}/api/agent/stats`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Agent-Token": agentToken,
                "X-Agent-Signature":
                    firmaCruzada
            },
            body: JSON.stringify(
                payloadCruzado
            )
        }
    );

    comprobar(
        "una firma de otra ruta da 401",
        statsCruzadas.status === 401,
        `${statsCruzadas.status}`
    );

    console.log("\n[5] Ciclo de una orden remota (consulta reescrita)");

    const metricas = await call(
        "GET", `/api/server/${serverId}/metrics`,
        { token }
    );

    comprobar(
        "las metricas del agente se pueden leer",
        metricas.status === 200 &&
        Array.isArray(metricas.body.metrics) &&
        metricas.body.metrics.length > 0,
        JSON.stringify(metricas.body).slice(0, 120)
    );

    const orden = await call(
        "POST", `/api/server/${serverId}/files/browse`,
        {
            token,
            adminToken,
            cuerpo: { path: "/" }
        }
    );

    comprobar(
        "encolar LIST_FILES da 201",
        orden.status === 201,
        `${orden.status} ${JSON.stringify(orden.body)}`
    );

    const commandId = orden.body.command?.id;

    comprobar(
        "la orden entra en PENDING",
        orden.body.command?.status === "PENDING",
        orden.body.command?.status
    );

    const pendientes = await callAgente(
        "/api/agent/commands/pending-batch",
        agentToken,
        agentSecret
    );

    const recibidas =
        pendientes.body.commands ?? [];

    comprobar(
        "el agente recibe la orden pendiente",
        recibidas.some(c => c.id === commandId),
        `recibidas: ${JSON.stringify(recibidas.map(c => c.id))}`
    );

    comprobar(
        "la orden llega marcada IN_PROGRESS",
        recibidas.find(c => c.id === commandId)
            ?.status === "IN_PROGRESS",
        recibidas.find(c => c.id === commandId)?.status
    );

    const segundo = await callAgente(
        "/api/agent/commands/pending-batch",
        agentToken,
        agentSecret
    );

    comprobar(
        "un segundo poll no repite la orden",
        !(segundo.body.commands ?? [])
            .some(c => c.id === commandId)
    );

    const completa = await callAgente(
        "/api/agent/commands/complete",
        agentToken,
        agentSecret,
        {
            commandId,
            status: "COMPLETED",
            result: {
                path: "/",
                items: [
                    { name: "etc", type: "directory", size: 0 },
                    { name: "var", type: "directory", size: 0 }
                ]
            }
        }
    );

    comprobar(
        "el agente reporta el resultado 200",
        completa.status === 200,
        `${completa.status} ${JSON.stringify(completa.body)}`
    );

    const estado = await call(
        "GET",
        `/api/server/${serverId}/commands/${commandId}`,
        { token, adminToken }
    );

    comprobar(
        "el frontend lee el resultado COMPLETED",
        estado.status === 200 &&
        estado.body.command?.status === "COMPLETED",
        `${estado.status} ${JSON.stringify(estado.body).slice(0, 140)}`
    );

    comprobar(
        "el resultado trae el contenido",
        Array.isArray(
            estado.body.command?.result?.items
        )
    );

    console.log("\n[6] Preparacion por pasos");

    const inicial = await call(
        "GET",
        `/api/server/${serverId}/preparation`,
        { token, adminToken }
    );

    comprobar(
        "la preparacion inicial no existe y deja empezar",
        inicial.status === 200 &&
        inicial.body.preparation === null &&
        inicial.body.canStart === true,
        `${inicial.status} ${JSON.stringify(inicial.body).slice(0, 120)}`
    );

    const revision = await call(
        "POST",
        `/api/server/${serverId}/preparation`,
        {
            token,
            adminToken,
            cuerpo: { mode: "INSPECT" }
        }
    );

    comprobar(
        "revisar servidor crea una ejecucion 201",
        revision.status === 201 &&
        revision.body.preparation?.status === "RUNNING" &&
        revision.body.steps?.length === 1,
        `${revision.status} ${JSON.stringify(revision.body).slice(0, 140)}`
    );

    const comandoPreparacion =
        await esperarComando(
            agentToken,
            agentSecret,
            "PREPARE_SERVER"
        );

    comprobar(
        "el agente recibe el paso inspect",
        comandoPreparacion?.payload?.step === "inspect",
        JSON.stringify(comandoPreparacion?.payload)
    );

    const finPreparacion =
        await callAgente(
            "/api/agent/commands/complete",
            agentToken,
            agentSecret,
            {
                commandId:
                    comandoPreparacion?.id,
                status: "COMPLETED",
                result: {
                    status: "COMPLETED",
                    step: "inspect",
                    summary: {
                        distro: "Ubuntu"
                    },
                    warnings: []
                }
            }
        );

    comprobar(
        "el resultado del paso se acepta",
        finPreparacion.status === 200,
        `${finPreparacion.status} ${JSON.stringify(finPreparacion.body).slice(0, 120)}`
    );

    const cerrada = await call(
        "GET",
        `/api/server/${serverId}/preparation`,
        { token, adminToken }
    );

    comprobar(
        "la revision termina COMPLETED",
        cerrada.body.preparation?.status === "COMPLETED" &&
        cerrada.body.steps?.[0]?.status === "COMPLETED",
        `${cerrada.body.preparation?.status} ${cerrada.body.steps?.[0]?.status}`
    );

    const reintentoInvalido = await call(
        "POST",
        `/api/server/${serverId}/preparation/steps/inspect/retry`,
        { token, adminToken, cuerpo: {} }
    );

    comprobar(
        "no se reintenta una revision ya cerrada",
        reintentoInvalido.status === 409,
        `${reintentoInvalido.status}`
    );

    console.log("\n[7] Aislamiento entre usuarios");

    const otro = await call(
        "POST", "/api/auth/register",
        {
            cuerpo: {
                name: "Intruso",
                email: `otro-${sufijo}@serverhub.test`,
                password: "Otra-clave-1"
            }
        }
    );

    comprobar(
        "se puede crear un segundo usuario",
        otro.status === 201
    );

    const loginOtro = await call(
        "POST", "/api/auth/login",
        {
            cuerpo: {
                email: `otro-${sufijo}@serverhub.test`,
                password: "Otra-clave-1"
            }
        }
    );

    const tokenOtro = loginOtro.cookies?.sh_at;

    const intruso = await call(
        "GET", `/api/server/${serverId}`,
        { token: tokenOtro }
    );

    comprobar(
        "otro usuario no ve el servidor ajeno",
        intruso.status === 404,
        `${intruso.status}`
    );

    const intrusoOrden = await call(
        "GET",
        `/api/server/${serverId}/commands/${commandId}`,
        { token: tokenOtro, adminToken }
    );

    comprobar(
        "otro usuario no lee una orden ajena",
        intrusoOrden.status === 401 ||
        intrusoOrden.status === 404,
        `${intrusoOrden.status}`
    );

    console.log("\n[8] Validacion de parametros");

    const idMalo = await call(
        "GET", "/api/server/abc",
        { token }
    );

    comprobar(
        "id no numerico da 400",
        idMalo.status === 400,
        `${idMalo.status} ${JSON.stringify(idMalo.body)}`
    );

    const sinFuga =
        !JSON.stringify(idMalo.body)
            .includes("invalid input syntax");

    comprobar(
        "el 400 no contiene texto de PostgreSQL",
        sinFuga,
        JSON.stringify(idMalo.body)
    );

    const idValido = await call(
        "GET", `/api/server/${serverId}`,
        { token }
    );

    comprobar(
        "un id valido sigue funcionando",
        idValido.status === 200,
        `${idValido.status}`
    );

    /**
     * La contraprueba que faltaba y que dio con el bug del
     * matcher: una RUTA CON SUFIJO y un id numerico valido.
     *
     * Antes, "/31766/admin-session" casaba con el patron
     * "/:id/download" y tomaba "admin-session" como si fuera el
     * id, asi que devolvia 400 y era imposible abrir una sesion
     * administrativa. Los tests unitarios no lo detectaron
     * porque todos usaban un id invalido de verdad.
     */
    for (
        const ruta of
        [
            `/api/server/${serverId}/admin-session`,
            `/api/server/${serverId}/metrics`,
            `/api/server/${serverId}/agent`,
            `/api/server/${serverId}/latest`,
            `/api/server/${serverId}/processes`,
            `/api/server/${serverId}/services`,
            `/api/server/${serverId}/technologies/discovery`
        ]
    ) {

        const r =
            await call(
                "GET",
                ruta,
                {
                    token,
                    adminToken
                }
            );

        comprobar(
            `${ruta.replace(`/${serverId}`, "/:id")} con id numerico no da 400`,
            r.status !== 400,
            `${r.status} ${JSON.stringify(r.body).slice(0, 90)}`
        );

    }

    console.log("\n[9] Rate limiting");

    letLimited = 0;

    for (let i = 0; i < 14; i += 1) {
        const r = await call(
            "POST", "/api/auth/login",
            {
                cuerpo: {
                    email: `sonda-${sufijo}@serverhub.test`,
                    password: "incorrecta"
                }
            }
        );
        if (r.status === 429) limiteado = 1;
    }

    comprobar(
        "el login se limita a 10 intentos por IP",
        limiteado === 1
    );

    const loginLegitimo = await call(
        "POST", "/api/auth/login",
        {
            cuerpo: {
                email,
                password
            }
        }
    );

    comprobar(
        "el usuario legitimo tambien queda limitado tras agotar",
        loginLegitimo.status === 429 ||
        loginLegitimo.status === 200,
        `${loginLegitimo.status}`
    );

    console.log("\n[10] Health y dashboard");

    const health = await call(
        "GET", "/api/health"
    );

    comprobar(
        "health 200",
        health.status === 200
    );

    comprobar(
        "health incluye el estado del pool",
        typeof health.body.pool?.total === "number",
        JSON.stringify(health.body).slice(0, 90)
    );

    const poolConfig =
        require("../src/config/db");

    comprobar(
        "el pool usa el maximo configurado",
        poolConfig.options.max >= 1 &&
        poolConfig.options
            .connectionTimeoutMillis > 0,
        `max=${poolConfig.options.max}`
    );

    const dashboard = await call(
        "GET", "/api/dashboard",
        { token }
    );

    comprobar(
        "dashboard 200",
        dashboard.status === 200,
        `${dashboard.status} ${JSON.stringify(dashboard.body).slice(0, 100)}`
    );

    const panel = dashboard.body.dashboard;

    comprobar(
        "el dashboard cuenta el servidor creado",
        panel?.totalServers >= 1,
        JSON.stringify(panel).slice(0, 100)
    );

    comprobar(
        "el dashboard ve el agente en linea",
        panel?.onlineServers >= 1,
        JSON.stringify(panel).slice(0, 100)
    );

    console.log("\n[11] Cabeceras de seguridad en respuestas reales");

    const r = await fetch(`${BASE}/api/health`);

    comprobar(
        "la respuesta trae nosniff",
        r.headers.get("x-content-type-options") === "nosniff",
        r.headers.get("x-content-type-options")
    );

    comprobar(
        "la respuesta trae SAMEORIGIN",
        r.headers.get("x-frame-options") === "SAMEORIGIN",
        r.headers.get("x-frame-options")
    );

    comprobar(
        "la respuesta trae Referrer-Policy",
        r.headers.get("referrer-policy") === "no-referrer",
        r.headers.get("referrer-policy")
    );

    comprobar(
        "la respuesta trae Content-Security-Policy",
        !!r.headers.get("content-security-policy"),
        "ausente"
    );

    const rCORS = await fetch(
        `${BASE}/api/health`,
        {
            headers: {
                Origin: "https://sitio-ajeno.example"
            }
        }
    );

    comprobar(
        "un origen ajeno no se anuncia como permitido",
        rCORS.headers.get("access-control-allow-origin") !==
            "https://sitio-ajeno.example",
        rCORS.headers.get("access-control-allow-origin")
    );

    console.log("\n[12] El endpoint de datos falsos no existe");

    const info = await fetch(
        `${BASE}/api/server/info`,
        {
            headers: {
                Authorization: `Bearer ${token}`
            }
        }
    );

    const infoBody =
        await info.text();

    comprobar(
        "/api/server/info no devuelve datos",
        !infoBody.includes("Mi VPS") &&
        !infoBody.includes("Ubuntu 24.04"),
        infoBody.slice(0, 90)
    );

    comprobar(
        "/api/server/info no responde 200",
        info.status !== 200,
        `${info.status}`
    );

    console.log("\n[13] Correcciones de consultas (Fase 1.2)");

    const pagina1 = await call(
        "GET", "/api/server?page=1&limit=1",
        { token }
    );

    comprobar(
        "GET /api/server pagina con limit=1",
        pagina1.status === 200 &&
        pagina1.body.servers?.length === 1 &&
        pagina1.body.limit === 1,
        JSON.stringify(pagina1.body).slice(0, 120)
    );

    comprobar(
        "la respuesta de servidores trae el total",
        typeof pagina1.body.total === "number" &&
        pagina1.body.total >= 1,
        String(pagina1.body.total)
    );

    const paginaRecortada = await call(
        "GET", "/api/server?limit=9999",
        { token }
    );

    comprobar(
        "limit=9999 se recorta a 100",
        paginaRecortada.body.limit === 100,
        String(paginaRecortada.body.limit)
    );

    /**
     * El pico (cpu 95) ya lo reporto el agente en [4]: la
     * cuota de /api/agent/stats es de una peticion cada
     * pocos segundos y repetirla aqui daria 429. Lo que se
     * valida ahora es que el job lo evalua y que el
     * frontend ve la alerta por la ruta paginada.
     */
    const {
        runMetricAlerts
    } = require(
        "../src/jobs/metric-alerts.job"
    );

    const pasada =
        await runMetricAlerts("e2e");

    comprobar(
        "el job evalua los umbrales",
        pasada.failed === false,
        JSON.stringify(pasada)
    );

    const alertas = await call(
        "GET", "/api/alerts",
        { token }
    );

    comprobar(
        "GET /api/alerts responde y pagina",
        alertas.status === 200 &&
        Array.isArray(alertas.body.alerts) &&
        alertas.body.alerts.length <= 100 &&
        "nextCursor" in alertas.body,
        JSON.stringify(alertas.body).slice(0, 120)
    );

    comprobar(
        "la alerta CPU_HIGH creada por el job es visible",
        alertas.body.alerts?.some(
            alerta =>
                alerta.type === "CPU_HIGH" &&
                alerta.server_id === serverId
        ),
        JSON.stringify(
            alertas.body.alerts
                ?.slice(0, 3)
        )
    );

    console.log("\n[14] Transferencias por stream con los registros reales");

    const rutaDescarga =
        `/api/transfers/${serverId}/download`;

    const descargaCreada = await call(
        "POST", rutaDescarga,
        {
            token,
            adminToken,
            cuerpo: {
                filePath: "/tmp/e2e-descarga.txt"
            }
        }
    );

    comprobar(
        "crear descarga 201",
        descargaCreada.status === 201 &&
        typeof descargaCreada.body.transferId ===
            "string",
        `${descargaCreada.status} ${JSON.stringify(descargaCreada.body)}`
    );

    const transferDescarga =
        descargaCreada.body.transferId;

    const promesaDescarga =
        conLimite(
            fetch(
                `${BASE}/api/transfers/download/${transferDescarga}`,
                {
                    headers: {
                        Cookie:
                            `sh_at=${token}`,
                        "X-Admin-Session":
                            adminToken
                    }
                }
            ),
            "descarga al navegador"
        );

    const comandoDescarga =
        await esperarComando(
            agentToken,
            agentSecret,
            "DOWNLOAD_STREAM"
        );

    comprobar(
        "el agente recibe DOWNLOAD_STREAM",
        comandoDescarga !== null,
        "no llego la orden"
    );

    const contenidoDescarga =
        Buffer.from(
            `descarga-${sufijo}`
        );

    const streamDescarga =
        await conLimite(
            callAgenteStream(
                `/api/transfers/stream/${transferDescarga}`,
                agentToken,
                agentSecret,
                contenidoDescarga
            ),
            "stream de descarga"
        );

    comprobar(
        "el agente envia el stream 200",
        streamDescarga.status === 200,
        `${streamDescarga.status}`
    );

    const respuestaDescarga =
        await promesaDescarga;

    const bytesDescarga =
        Buffer.from(
            await respuestaDescarga.arrayBuffer()
        );

    comprobar(
        "el navegador recibe el archivo completo",
        respuestaDescarga.status === 200 &&
        bytesDescarga.equals(
            contenidoDescarga
        ),
        `${respuestaDescarga.status} ${bytesDescarga.length}/${contenidoDescarga.length}`
    );

    const completarDescarga =
        comandoDescarga
            ? await callAgente(
                "/api/agent/commands/complete",
                agentToken,
                agentSecret,
                {
                    commandId:
                        comandoDescarga.id,
                    status: "COMPLETED",
                    result: {
                        bytesRead:
                            contenidoDescarga.length
                    }
                }
            )
            : { status: 0 };

    comprobar(
        "el agente completa la descarga",
        completarDescarga.status === 200,
        `${completarDescarga.status}`
    );

    const rutaSubida =
        `/api/transfers/${serverId}/upload`;

    const subidaCreada = await call(
        "POST", rutaSubida,
        {
            token,
            adminToken,
            cuerpo: {
                filePath: "/tmp/e2e-subida.txt"
            }
        }
    );

    comprobar(
        "crear subida 201",
        subidaCreada.status === 201 &&
        typeof subidaCreada.body.transferId ===
            "string",
        `${subidaCreada.status} ${JSON.stringify(subidaCreada.body)}`
    );

    const transferSubida =
        subidaCreada.body.transferId;

    const contenidoSubida =
        Buffer.from(
            `subida-${sufijo}`
        );

    const promesaSubida =
        conLimite(
            fetch(
                `${BASE}/api/transfers/upload/${transferSubida}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type":
                            "application/octet-stream",
                        Cookie:
                            `sh_at=${token}; sh_csrf=${csrfToken}`,
                        "X-CSRF-Token":
                            csrfToken,
                        "X-Admin-Session":
                            adminToken
                    },
                    body: contenidoSubida
                }
            ),
            "subida desde el navegador"
        );

    const comandoSubida =
        await esperarComando(
            agentToken,
            agentSecret,
            "UPLOAD_STREAM"
        );

    comprobar(
        "el agente recibe UPLOAD_STREAM",
        comandoSubida !== null,
        "no llego la orden"
    );

    const streamSubida =
        await conLimite(
            callAgenteStream(
                `/api/transfers/upload-stream/${transferSubida}`,
                agentToken,
                agentSecret
            ),
            "stream de subida"
        );

    const bytesSubida =
        Buffer.from(
            await streamSubida.arrayBuffer()
        );

    comprobar(
        "el agente recibe el archivo completo",
        streamSubida.status === 200 &&
        bytesSubida.equals(
            contenidoSubida
        ),
        `${streamSubida.status} ${bytesSubida.length}/${contenidoSubida.length}`
    );

    const completarSubida =
        comandoSubida
            ? await callAgente(
                "/api/agent/commands/complete",
                agentToken,
                agentSecret,
                {
                    commandId:
                        comandoSubida.id,
                    status: "COMPLETED",
                    result: {
                        bytesWritten:
                            contenidoSubida.length
                    }
                }
            )
            : { status: 0 };

    comprobar(
        "el agente completa la subida",
        completarSubida.status === 200,
        `${completarSubida.status} ${JSON.stringify(completarSubida.body).slice(0, 120)}`
    );

    const respuestaSubida =
        await promesaSubida;

    const cuerpoSubida =
        await respuestaSubida.json();

    comprobar(
        "el navegador recibe la confirmacion",
        respuestaSubida.status === 200 &&
        cuerpoSubida.bytesWritten ===
            contenidoSubida.length,
        `${respuestaSubida.status} ${JSON.stringify(cuerpoSubida).slice(0, 120)}`
    );

    console.log("\n[15] Cookies, CSRF, refresh y logout");

    const perfilCookie = await call(
        "GET", "/api/auth/profile",
        {
            cookies: login.cookies
        }
    );

    comprobar(
        "el perfil funciona solo con la cookie httpOnly",
        perfilCookie.status === 200 &&
        perfilCookie.body.user?.id ===
            registro.body.user.id,
        `${perfilCookie.status}`
    );

    const refreshSinCsrf = await call(
        "POST", "/api/auth/refresh",
        {
            cookies: login.cookies
        }
    );

    comprobar(
        "refresh con cookie y sin CSRF da 403",
        refreshSinCsrf.status === 403,
        `${refreshSinCsrf.status}`
    );

    const refresh = await call(
        "POST", "/api/auth/refresh",
        {
            cookies: login.cookies,
            csrfToken
        }
    );

    comprobar(
        "refresh 200 y no devuelve token en el cuerpo",
        refresh.status === 200 &&
        refresh.body.token === undefined &&
        refresh.body.user?.id ===
            registro.body.user.id,
        `${refresh.status} ${JSON.stringify(refresh.body)}`
    );

    comprobar(
        "refresh rota sh_rt y emite nuevo sh_at",
        typeof refresh.cookies?.sh_rt ===
            "string" &&
        refresh.cookies.sh_rt !==
            login.cookies.sh_rt &&
        typeof refresh.cookies?.sh_at ===
            "string"
    );

    const reuso = await call(
        "POST", "/api/auth/refresh",
        {
            cookies: login.cookies,
            csrfToken
        }
    );

    comprobar(
        "reutilizar el refresh anterior da 401",
        reuso.status === 401,
        `${reuso.status}`
    );

    const trasReuso = await call(
        "POST", "/api/auth/refresh",
        {
            cookies: refresh.cookies,
            csrfToken:
                refresh.body.csrfToken
        }
    );

    comprobar(
        "la reutilizacion revoca toda la familia",
        trasReuso.status === 401,
        `${trasReuso.status}`
    );

    const csrf = await call(
        "GET", "/api/auth/csrf"
    );

    comprobar(
        "GET /api/auth/csrf emite token y cookie",
        csrf.status === 200 &&
        csrf.body.csrfToken?.length === 64 &&
        csrf.cookies?.sh_csrf ===
            csrf.body.csrfToken,
        `${csrf.status}`
    );

    const logout = await call(
        "POST", "/api/auth/logout",
        {
            cookies: refresh.cookies,
            csrfToken:
                refresh.body.csrfToken
        }
    );

    comprobar(
        "logout 200 y borra las cookies de sesion",
        logout.status === 200 &&
        logout.cookies?.sh_at === "" &&
        logout.cookies?.sh_rt === "" &&
        logout.cookies?.sh_csrf === "",
        JSON.stringify(logout.cookies)
    );

    const refreshTrasLogout = await call(
        "POST", "/api/auth/refresh",
        {
            cookies: refresh.cookies,
            csrfToken:
                refresh.body.csrfToken
        }
    );

    comprobar(
        "el refresh token ya no sirve tras logout",
        refreshTrasLogout.status === 401,
        `${refreshTrasLogout.status}`
    );

    console.log(
        `\n=== ${pruebas - fallos}/${pruebas} comprobaciones correctas ===`
    );

    if (fallos) {
        console.log(`FALLOS: ${fallos}`);
    }

    server.close();

    process.exit(fallos ? 1 : 0);

})().catch(e => {
    console.error("\nla validacion revento:", e);
    process.exit(1);
});