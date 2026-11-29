const registrationKeyService =
    require("../services/registration-key.service");

const agentInstallerService =
    require("../services/agent-installer.service");

async function createKey(req, res) {

    try {

        const key =
            await registrationKeyService.createKey(
                req.user.id,
                req.body.serverId
            );

        /**
         * El comando se arma aqui y no en el frontend: la URL
         * publica puede venir de configuracion o del Host, y el
         * navegador no debe adivinarla.
         */
        const install =
            agentInstallerService.datosInstalacion(
                req,
                key.registration_key
            );

        res.status(201).json({
            success: true,
            key,
            install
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