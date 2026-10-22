const {
    AGENT_AUTH_MODE
} = require("../config/env");

const {
    authenticateAgentRequest
} = require(
    "../services/agent-auth.service"
);

/**
 * Los streams no llevan cuerpo, asi que la firma se calcula
 * con metodo, ruta, timestamp y nonce. Durante el rollout, un
 * agente antiguo que solo manda su token se acepta en legacy;
 * en strict eso es 401.
 */
async function authenticateAgentStream(
    req,
    res,
    next
) {

    try {

        const modoLegacy =
            AGENT_AUTH_MODE === "legacy";

        const resultado =
            await authenticateAgentRequest(
                req,
                {
                    firmaObligatoria:
                        !modoLegacy,
                    permitirSoloToken:
                        modoLegacy
                }
            );

        if (!resultado.ok) {

            return res
                .status(resultado.status)
                .json({
                    success: false,
                    message:
                        resultado.message
                });

        }

        req.agent = resultado.agent;

        next();

    } catch (error) {

        return res.status(500).json({
            success: false,
            message:
                "Error validando agente"
        });

    }

}

module.exports = {
    authenticateAgentStream
};
