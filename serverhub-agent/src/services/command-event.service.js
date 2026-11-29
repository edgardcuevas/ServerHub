const http = require("../utils/http");

const logger =
    require("../utils/logger");

const {
    generarFirmaPeticion
} = require(
    "../utils/signature"
);

const {
    generarNonce
} = require(
    "../utils/nonce"
);

/**
 * El agente no manda una peticion por linea: con una instalacion
 * de paquetes eso serian cientos de peticiones y el log llegaria
 * a cuentagotas. Se agrupa y se envia cada medio segundo.
 */
const INTERVALO_ENVIO_MS = 500;

const MAX_EVENTOS_POR_LOTE = 50;

const MAX_LARGO_MENSAJE = 4000;

async function enviarLote(commandId, credentials, events) {

    const payload = {
        timestamp: Date.now(),
        nonce: generarNonce(),
        events
    };

    const ruta =
        `/api/agent/commands/${commandId}/events`;

    const firma =
        generarFirmaPeticion({
            method: "POST",
            path: ruta,
            timestamp: payload.timestamp,
            nonce: payload.nonce,
            secret: credentials.agentSecret
        });

    await http.post(
        ruta,
        payload,
        {
            headers: {
                "X-Agent-Token": credentials.agentToken,
                "X-Agent-Signature": firma
            },
            timeout: 5000
        }
    );

}

/**
 * Crea el reportador de un comando.
 *
 * `enviar` e `intervaloMs` existen para las pruebas: en produccion
 * se usan el envio real y el intervalo por defecto.
 */
function crearReportador(commandId, credentials, opciones = {}) {

    const enviar = opciones.enviar || enviarLote;

    const intervaloMs =
        Number.isFinite(opciones.intervaloMs) &&
        opciones.intervaloMs > 0
            ? opciones.intervaloMs
            : INTERVALO_ENVIO_MS;

    let secuencia = 0;
    let pendientes = [];
    let temporizador = null;
    let cerrado = false;
    let fallo = false;
    let cadena = Promise.resolve();

    function programar() {

        if (temporizador || cerrado) {
            return;
        }

        temporizador = setTimeout(() => {
            temporizador = null;
            flush();
        }, intervaloMs);

        if (typeof temporizador.unref === "function") {
            temporizador.unref();
        }

    }

    function flush() {

        if (pendientes.length === 0) {
            return cadena;
        }

        const lote =
            pendientes.splice(0, MAX_EVENTOS_POR_LOTE);

        cadena = cadena
            .then(() => enviar(commandId, credentials, lote))
            .catch(() => {
                fallo = true;
            });

        if (pendientes.length > 0) {
            programar();
        }

        return cadena;

    }

    function emitir(stream, message) {

        if (cerrado) {
            return;
        }

        const texto = String(message ?? "");

        if (texto === "") {
            return;
        }

        pendientes.push({
            seq: ++secuencia,
            stream,
            message: texto.slice(0, MAX_LARGO_MENSAJE)
        });

        if (pendientes.length >= MAX_EVENTOS_POR_LOTE) {
            flush();
            return;
        }

        programar();

    }

    async function cerrar() {

        cerrado = true;

        if (temporizador) {
            clearTimeout(temporizador);
            temporizador = null;
        }

        while (pendientes.length > 0) {
            flush();
            await cadena;
        }

        await cadena;

        if (fallo) {
            logger.warn(
                `No se pudo enviar el progreso del comando ${commandId}`
            );
        }

    }

    return {
        emitir,
        cerrar,
        stdout: message => emitir("stdout", message),
        stderr: message => emitir("stderr", message)
    };

}

module.exports = {
    INTERVALO_ENVIO_MS,
    MAX_EVENTOS_POR_LOTE,
    crearReportador
};
