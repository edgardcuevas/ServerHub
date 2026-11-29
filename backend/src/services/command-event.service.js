const pool = require("../config/db");

/**
 * Un comando puede emitir miles de lineas (una instalacion de
 * paquetes). Guardarlas todas haria crecer la tabla sin limite y
 * el panel no las lee todas: conservamos solo las ultimas.
 */
const MAX_EVENTOS_POR_COMANDO = 2000;

/**
 * Un lote grande en una sola peticion bloquea el hilo de red del
 * agente. El agente ya agrupa de 50 en 50; esto es el limite duro.
 */
const MAX_EVENTOS_POR_LOTE = 100;

const MAX_LARGO_MENSAJE = 4000;

const STREAMS_VALIDOS = new Set([
    "stdout",
    "stderr",
    "system"
]);

function errorHttp(statusCode, message) {

    const error = new Error(message);
    error.statusCode = statusCode;
    return error;

}

function enterosPositivos(valor) {

    return (
        Number.isInteger(valor) &&
        valor >= 1 &&
        valor <= 2147483647
    );

}

function normalizarEvento(evento) {

    if (!evento || typeof evento !== "object") {
        throw errorHttp(400, "Evento no válido");
    }

    if (!enterosPositivos(evento.seq)) {
        throw errorHttp(400, "Secuencia no válida");
    }

    const stream = String(evento.stream || "stdout").toLowerCase();

    if (!STREAMS_VALIDOS.has(stream)) {
        throw errorHttp(400, "Stream no válido");
    }

    if (typeof evento.message !== "string") {
        throw errorHttp(400, "Mensaje no válido");
    }

    return {
        seq: evento.seq,
        stream,
        message: evento.message.slice(0, MAX_LARGO_MENSAJE)
    };

}

function normalizarLote(events) {

    if (!Array.isArray(events) || events.length === 0) {
        throw errorHttp(400, "Eventos requeridos");
    }

    if (events.length > MAX_EVENTOS_POR_LOTE) {
        throw errorHttp(400, "Demasiados eventos en el lote");
    }

    return events.map(normalizarEvento);

}

/**
 * El comando debe pertenecer al agente que firma la peticion. Sin
 * esta comprobacion cualquier agente podria escribir en el log de
 * un comando ajeno.
 */
async function assertComandoDelAgente(commandId, agentId) {

    const result = await pool.query(
        `
        SELECT id
        FROM agent_commands
        WHERE id = $1
        AND agent_id = $2
        `,
        [commandId, agentId]
    );

    if (!result.rows[0]) {
        throw errorHttp(404, "Comando no encontrado");
    }

}

async function recortarEventos(commandId) {

    await pool.query(
        `
        DELETE FROM agent_command_events
        WHERE command_id = $1
        AND id NOT IN (
            SELECT id
            FROM agent_command_events
            WHERE command_id = $1
            ORDER BY seq DESC
            LIMIT $2
        )
        `,
        [commandId, MAX_EVENTOS_POR_COMANDO]
    );

}

async function appendCommandEvents(agentId, commandId, events) {

    const normalizados = normalizarLote(events);

    await assertComandoDelAgente(commandId, agentId);

    const seqs = normalizados.map(evento => evento.seq);
    const streams = normalizados.map(evento => evento.stream);
    const mensajes = normalizados.map(evento => evento.message);

    const result = await pool.query(
        `
        INSERT INTO agent_command_events
        (
            command_id,
            seq,
            stream,
            message
        )
        SELECT $1, seq, stream, message
        FROM UNNEST(
            $2::int[],
            $3::text[],
            $4::text[]
        ) AS lote(seq, stream, message)
        ON CONFLICT (command_id, seq) DO NOTHING
        `,
        [commandId, seqs, streams, mensajes]
    );

    await recortarEventos(commandId);

    return {
        accepted: result.rowCount,
        received: normalizados.length
    };

}

async function assertComandoDelUsuario(userId, serverId, commandId) {

    const result = await pool.query(
        `
        SELECT c.id
        FROM agent_commands c
        JOIN agents a ON a.id = c.agent_id
        JOIN servers s ON s.id = a.server_id
        WHERE c.id = $1
        AND s.id = $2
        AND s.user_id = $3
        `,
        [commandId, serverId, userId]
    );

    if (!result.rows[0]) {
        throw errorHttp(404, "Comando no encontrado");
    }

}

async function getCommandEvents(userId, serverId, commandId, afterSeq = 0) {

    const desde = Number.isInteger(Number(afterSeq))
        ? Math.max(0, Number(afterSeq))
        : 0;

    await assertComandoDelUsuario(userId, serverId, commandId);

    const result = await pool.query(
        `
        SELECT seq, stream, message, created_at
        FROM agent_command_events
        WHERE command_id = $1
        AND seq > $2
        ORDER BY seq ASC
        LIMIT 500
        `,
        [commandId, desde]
    );

    const events = result.rows;

    return {
        events,
        nextSeq: events.length > 0
            ? events[events.length - 1].seq
            : desde
    };

}

module.exports = {
    MAX_EVENTOS_POR_COMANDO,
    MAX_EVENTOS_POR_LOTE,
    MAX_LARGO_MENSAJE,
    appendCommandEvents,
    getCommandEvents
};
