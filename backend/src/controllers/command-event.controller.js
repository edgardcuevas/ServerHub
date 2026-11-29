const {
    esEnteroPositivo
} = require(
    "../middlewares/validate-params.middleware"
);

const {
    appendCommandEvents,
    getCommandEvents
} = require(
    "../services/command-event.service"
);

function responderError(res, error) {

    return res
        .status(error.statusCode || 500)
        .json({
            success: false,
            message: error.message
        });

}

function parseId(value) {

    if (!esEnteroPositivo(value)) {
        const error = new Error("Identificador no válido");
        error.statusCode = 400;
        throw error;
    }

    return Number(value);

}

function parseAfter(value) {

    if (
        value === undefined ||
        value === null ||
        value === ""
    ) {
        return 0;
    }

    const texto = String(value);

    if (!/^[0-9]+$/.test(texto)) {
        const error = new Error("Cursor no válido");
        error.statusCode = 400;
        throw error;
    }

    return Number(texto);

}

/**
 * El agente envia su propio progreso. El cuerpo lleva timestamp y
 * nonce porque la firma cubre esos valores, igual que en /complete.
 */
async function appendEvents(req, res) {

    try {

        const resultado = await appendCommandEvents(
            req.agent.id,
            parseId(req.params.id),
            req.body?.events
        );

        return res.status(202).json({
            success: true,
            ...resultado
        });

    } catch (error) {

        return responderError(res, error);

    }

}

async function listEvents(req, res) {

    try {

        const resultado = await getCommandEvents(
            req.user.id,
            parseId(req.params.id),
            parseId(req.params.commandId),
            parseAfter(req.query.after)
        );

        return res.json({
            success: true,
            ...resultado
        });

    } catch (error) {

        return responderError(res, error);

    }

}

module.exports = {
    appendEvents,
    listEvents
};
