const service = require("../services/maintenance.service");

const {
    esEnteroPositivo
} = require("../middlewares/validate-params.middleware");

function parseId(value) {

    if (!esEnteroPositivo(value)) {

        const error = new Error("Identificador no válido");
        error.statusCode = 400;
        throw error;

    }

    return Number(value);

}

function responderError(res, error) {

    return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message
    });

}

async function listWindows(req, res) {

    try {

        const windows = await service.listWindows(
            req.user.id,
            parseId(req.params.id)
        );

        res.json({
            success: true,
            windows
        });

    } catch (error) {

        responderError(res, error);

    }

}

async function createWindow(req, res) {

    try {

        const window = await service.createWindow(
            req.user.id,
            parseId(req.params.id),
            req.body
        );

        res.status(201).json({
            success: true,
            window
        });

    } catch (error) {

        responderError(res, error);

    }

}

async function deleteWindow(req, res) {

    try {

        const window = await service.deleteWindow(
            req.user.id,
            parseId(req.params.id),
            parseId(req.params.windowId)
        );

        res.json({
            success: true,
            window
        });

    } catch (error) {

        responderError(res, error);

    }

}

module.exports = {
    listWindows,
    createWindow,
    deleteWindow
};
