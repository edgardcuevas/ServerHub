const registrationKeyService =
    require("../services/registration-key.service");

async function createKey(req, res) {

    try {

        const key =
            await registrationKeyService.createKey(
                req.user.id,
                req.body.serverId
            );

        res.status(201).json({
            success: true,
            key
        });

    } catch (error) {

        res.status(error.statusCode || 500).json({
            success: false,
            code: error.statusCode
                ? "REQUEST_ERROR"
                : "INTERNAL_ERROR",
            message: error.statusCode
                ? error.message
                : "Error interno del servidor"
        });

    }
}
async function getKeys(req, res) {

    try {

        const keys =
            await registrationKeyService.getKeys(
                req.user.id
            );

        res.json({
            success: true,
            keys
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            code: "INTERNAL_ERROR",
            message: "Error interno del servidor"
        });

    }
}

module.exports = {
    createKey,
    getKeys
};