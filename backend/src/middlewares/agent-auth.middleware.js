const {
    AGENT_AUTH_MODE
} = require("../config/env");

const {
    authenticateAgentRequest
} = require(
    "../services/agent-auth.service"
);

/**
 * En `legacy` se sigue aceptando la firma anterior (solo
 * cuerpo) para no romper a los agentes ya desplegados. En
 * `strict` solo vale la firma nueva, que cubre metodo y ruta.
 */
async function authenticateAgent(
    req,
    res,
    next
) {

    try {

        const resultado =
            await authenticateAgentRequest(
                req,
                {
                    firmaObligatoria: true,
                    permitirFirmaLegacy:
                        AGENT_AUTH_MODE ===
                        "legacy"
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
    authenticateAgent
};
