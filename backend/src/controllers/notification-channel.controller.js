const service = require("../services/notification-channel.service");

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

async function listChannels(req, res) {

    try {

        const channels = await service.listChannels(req.user.id);

        res.json({
            success: true,
            channels
        });

    } catch (error) {

        responderError(res, error);

    }

}

function getCapabilities(req, res) {

    res.json({
        success: true,
        capabilities: service.getCapabilities()
    });

}

async function createChannel(req, res) {

    try {

        const channel = await service.createChannel(
            req.user.id,
            req.body
        );

        res.status(201).json({
            success: true,
            channel
        });

    } catch (error) {

        responderError(res, error);

    }

}

async function updateChannel(req, res) {

    try {

        const channel = await service.updateChannel(
            req.user.id,
            parseId(req.params.id),
            req.body
        );

        res.json({
            success: true,
            channel
        });

    } catch (error) {

        responderError(res, error);

    }

}

async function deleteChannel(req, res) {

    try {

        const channel = await service.deleteChannel(
            req.user.id,
            parseId(req.params.id)
        );

        res.json({
            success: true,
            channel
        });

    } catch (error) {

        responderError(res, error);

    }

}

async function testChannel(req, res) {

    try {

        const channel = await service.testChannel(
            req.user.id,
            parseId(req.params.id)
        );

        res.json({
            success: true,
            message: `Notificación de prueba enviada por ${channel.name}`,
            channel
        });

    } catch (error) {

        responderError(res, error);

    }

}

module.exports = {
    listChannels,
    getCapabilities,
    createChannel,
    updateChannel,
    deleteChannel,
    testChannel
};
