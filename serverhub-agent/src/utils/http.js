const { Readable } = require("stream");

const config =
    require("../config/config.json");

const DEFAULT_TIMEOUT_MS =
    30000;

/**
 * 502/503/504 suelen venir de un proxy que no encuentra el
 * backend, no de un error de la aplicacion. Merece la pena
 * probar la siguiente URL; un 401 o un 400 no.
 */
const ESTADOS_REINTENTABLES =
    new Set([502, 503, 504]);

const RUTA_PATTERN =
    /^\/[A-Za-z0-9._~\-/]*$/;

let indicePreferido = 0;

function normalizarUrl(valor) {

    if (typeof valor !== "string") {
        return null;
    }

    const limpia =
        valor.trim().replace(/\/+$/, "");

    if (!/^https?:\/\/[^\s]+$/.test(limpia)) {
        return null;
    }

    return limpia;

}

/**
 * apiUrl es la principal. apiFallbackUrls permite dominios o IP
 * alternativas cuando el panel cambia de direccion o un proxy
 * deja de responder.
 */
function listaUrls() {

    const urls = [];

    const agregar = (valor) => {

        const normalizada =
            normalizarUrl(valor);

        if (
            normalizada &&
            !urls.includes(normalizada)
        ) {

            urls.push(normalizada);

        }

    };

    agregar(config.apiUrl);

    if (Array.isArray(config.apiFallbackUrls)) {

        for (const url of config.apiFallbackUrls) {

            agregar(url);

        }

    }

    return urls;

}

function reiniciarFailover() {

    indicePreferido = 0;

}

function errorDeTamano(maximo) {

    const error = new Error(
        `La respuesta supera el maximo permitido (${maximo} bytes)`
    );

    error.code = "MAX_CONTENT_LENGTH";

    return error;

}

function errorHttp(url, respuesta, datos) {

    const error = new Error(
        `Request failed with status code ${respuesta.status} (${url})`
    );

    error.response = {
        status: respuesta.status,
        data: datos
    };

    return error;

}

function esStream(valor) {

    return Boolean(
        valor &&
        typeof valor.pipe === "function"
    );

}

function tieneContentType(headers) {

    return Object.keys(headers).some(
        nombre =>
            nombre.toLowerCase() ===
            "content-type"
    );

}

function prepararCuerpo(cuerpo, headers) {

    if (
        cuerpo === undefined ||
        cuerpo === null ||
        typeof cuerpo === "string" ||
        Buffer.isBuffer(cuerpo) ||
        esStream(cuerpo)
    ) {

        return cuerpo;

    }

    if (!tieneContentType(headers)) {

        headers["Content-Type"] =
            "application/json";

    }

    return JSON.stringify(cuerpo);

}

async function leerCuerpo(respuesta, tipo) {

    if (tipo === "stream") {

        if (!respuesta.body) {

            throw new Error(
                "La respuesta no tiene cuerpo"
            );

        }

        return Readable.fromWeb(
            respuesta.body
        );

    }

    if (tipo === "arraybuffer") {

        return Buffer.from(
            await respuesta.arrayBuffer()
        );

    }

    const texto =
        await respuesta.text();

    if (texto === "") {
        return null;
    }

    try {

        return JSON.parse(texto);

    } catch {

        return texto;

    }

}

async function solicitar(
    ruta,
    opciones = {}
) {

    if (!RUTA_PATTERN.test(ruta)) {

        throw new Error(
            "Ruta de peticion no valida"
        );

    }

    const urls = listaUrls();

    if (urls.length === 0) {

        throw new Error(
            "No hay apiUrl configurada"
        );

    }

    const metodo =
        (opciones.method || "GET").toUpperCase();

    const headers = {
        ...(opciones.headers || {})
    };

    const cuerpo =
        prepararCuerpo(
            opciones.body,
            headers
        );

    const timeout =
        opciones.timeout === 0
            ? 0
            : (
                Number.isFinite(opciones.timeout) &&
                opciones.timeout > 0
                    ? opciones.timeout
                    : DEFAULT_TIMEOUT_MS
            );

    let ultimoError = null;

    for (
        let intento = 0;
        intento < urls.length;
        intento += 1
    ) {

        const indice =
            (indicePreferido + intento) %
            urls.length;

        const base = urls[indice];
        const url = `${base}${ruta}`;

        const init = {
            method: metodo,
            headers
        };

        if (cuerpo !== undefined) {

            init.body = cuerpo;

            if (esStream(cuerpo)) {
                init.duplex = "half";
            }

        }

        if (timeout > 0) {
            init.signal = AbortSignal.timeout(timeout);
        }

        let respuesta;

        try {

            respuesta = await fetch(url, init);

        } catch (error) {

            ultimoError = error;
            continue;

        }

        const maximo =
            opciones.maxContentLength;

        const declarado =
            Number(
                respuesta.headers.get(
                    "content-length"
                )
            );

        if (
            Number.isFinite(declarado) &&
            maximo &&
            declarado > maximo
        ) {

            throw errorDeTamano(maximo);

        }

        let datos;

        try {

            datos = await leerCuerpo(
                respuesta,
                opciones.responseType
            );

        } catch (error) {

            ultimoError = error;
            continue;

        }

        if (!respuesta.ok) {

            const error = errorHttp(
                url,
                respuesta,
                datos
            );

            if (
                ESTADOS_REINTENTABLES.has(
                    respuesta.status
                ) &&
                intento < urls.length - 1
            ) {

                ultimoError = error;
                continue;

            }

            throw error;

        }

        if (
            Buffer.isBuffer(datos) &&
            maximo &&
            datos.length > maximo
        ) {

            throw errorDeTamano(maximo);

        }

        indicePreferido = indice;

        return {
            data: datos,
            status: respuesta.status,
            headers: respuesta.headers
        };

    }

    if (ultimoError) {
        throw ultimoError;
    }

    throw new Error(
        "No se pudo contactar con el panel"
    );

}

function get(ruta, opciones = {}) {

    return solicitar(
        ruta,
        {
            ...opciones,
            method: "GET"
        }
    );

}

function post(ruta, body, opciones = {}) {

    return solicitar(
        ruta,
        {
            ...opciones,
            method: "POST",
            body
        }
    );

}

module.exports = {
    DEFAULT_TIMEOUT_MS,
    ESTADOS_REINTENTABLES,
    get,
    listaUrls,
    normalizarUrl,
    post,
    reiniciarFailover
};
