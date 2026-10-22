const pool = require("../config/db");

const {
    firmarPeticion,
    firmarCuerpoLegacy,
    firmaValida,
    nonceValido,
    timestampValido,
    dentroDeVentana,
    coincide
} = require(
    "../utils/agent-signature.util"
);

const {
    consumeNonce
} = require("../utils/nonce-store");

function rechazo(message) {

    return {
        ok: false,
        status: 401,
        message
    };

}

function rutaDePeticion(req) {

    const url =
        req.originalUrl || req.url || "";

    const corte =
        url.indexOf("?");

    return corte === -1
        ? url
        : url.slice(0, corte);

}

/**
 * El cuerpo JSON trae timestamp y nonce. Los streams no tienen
 * cuerpo util (binario o vacio), asi que los leen de cabeceras.
 */
function extraerTimestampYNonce(req) {

    const cuerpo =
        req.body &&
        typeof req.body === "object"
            ? req.body
            : {};

    const rawTimestamp =
        cuerpo.timestamp !== undefined
            ? cuerpo.timestamp
            : req.header("X-Agent-Timestamp");

    const rawNonce =
        cuerpo.nonce !== undefined
            ? cuerpo.nonce
            : req.header("X-Agent-Nonce");

    const timestamp =
        typeof rawTimestamp === "number"
            ? rawTimestamp
            : Number(rawTimestamp);

    return {
        timestamp: timestampValido(timestamp)
            ? timestamp
            : null,
        nonce: rawNonce
    };

}

async function buscarAgente(token) {

    const result =
        await pool.query(
            `
            SELECT *
            FROM agents
            WHERE agent_token = $1
            `,
            [token]
        );

    return result.rows[0] || null;

}

/**
 * Comprueba token, caducidad, firma, timestamp y nonce en ese
 * orden. `permitirFirmaLegacy` solo cubre la firma anterior
 * (cuerpo); `permitirSoloToken` deja pasar streams de agentes
 * antiguos durante el rollout.
 */
async function authenticateAgentRequest(
    req,
    {
        firmaObligatoria = true,
        permitirFirmaLegacy = false,
        permitirSoloToken = false
    } = {}
) {

    const agentToken =
        req.header("X-Agent-Token");

    const signature =
        req.header("X-Agent-Signature");

    if (!agentToken) {
        return rechazo(
            "Credenciales del agente requeridas"
        );
    }

    if (
        firmaObligatoria &&
        !signature
    ) {
        return rechazo(
            "Credenciales del agente requeridas"
        );
    }

    const agent =
        await buscarAgente(agentToken);

    if (!agent) {
        return rechazo(
            "Agent token inválido"
        );
    }

    if (
        agent.token_expires_at &&
        new Date(agent.token_expires_at) <
            new Date()
    ) {
        return rechazo("Token expirado");
    }

    /**
     * Un stream antiguo sin firma no se valida: es justo el
     * comportamiento que se esta migrando. Con firma presente,
     * se exige siempre la validacion completa.
     */
    if (
        !signature &&
        permitirSoloToken
    ) {
        return { ok: true, agent };
    }

    const {
        timestamp,
        nonce
    } = extraerTimestampYNonce(req);

    if (!timestamp) {
        return rechazo(
            "Timestamp requerido"
        );
    }

    if (!nonceValido(nonce)) {
        return rechazo("Nonce inválido");
    }

    if (!dentroDeVentana(timestamp)) {
        return rechazo(
            "Petición expirada"
        );
    }

    const esperadaNueva =
        firmarPeticion({
            secret: agent.agent_secret,
            method: req.method,
            path: rutaDePeticion(req),
            timestamp,
            nonce
        });

    let firmaCorrecta =
        coincide(
            signature,
            esperadaNueva
        );

    if (
        !firmaCorrecta &&
        permitirFirmaLegacy &&
        firmaValida(signature)
    ) {

        firmaCorrecta = coincide(
            signature,
            firmarCuerpoLegacy({
                secret: agent.agent_secret,
                body: req.body
            })
        );

    }

    if (!firmaCorrecta) {
        return rechazo("Firma inválida");
    }

    /**
     * Se consume al final: un nonce de una peticion que fallo
     * la firma no debe quedar gastado.
     */
    const nonceNuevo =
        await consumeNonce(nonce);

    if (!nonceNuevo) {
        return rechazo(
            "Petición duplicada"
        );
    }

    return { ok: true, agent };

}

module.exports = {
    authenticateAgentRequest
};
