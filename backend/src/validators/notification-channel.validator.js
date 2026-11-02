const Joi = require("joi");

const TYPES = ["email", "webhook", "telegram"];

const FORMATS = ["generic", "slack", "discord"];

const emailConfig =
    Joi.object({
        address: Joi.string()
            .trim()
            .email({ tlds: { allow: false } })
            .max(254)
            .required()
    }).required();

const webhookConfig =
    Joi.object({
        url: Joi.string()
            .trim()
            .uri({ scheme: ["http", "https"] })
            .max(2048)
            .required(),
        format: Joi.string()
            .valid(...FORMATS)
            .default("generic"),
        secret: Joi.string()
            .allow("")
            .max(256)
    }).required();

const telegramConfig =
    Joi.object({
        botToken: Joi.string()
            .trim()
            .pattern(/^\d+:[A-Za-z0-9_-]{20,}$/)
            .required()
            .messages({
                "string.pattern.base":
                    "El bot token de Telegram no es válido"
            }),
        chatId: Joi.string()
            .trim()
            .max(64)
            .required()
    }).required();

const configSchema =
    Joi.when("type", {
        is: "email",
        then: emailConfig,
        otherwise: Joi.when("type", {
            is: "webhook",
            then: webhookConfig,
            otherwise: telegramConfig
        })
    });

const createSchema =
    Joi.object({
        type: Joi.string()
            .valid(...TYPES)
            .required(),
        name: Joi.string()
            .trim()
            .min(1)
            .max(80)
            .required(),
        enabled: Joi.boolean()
            .default(true),
        config: configSchema
    });

/**
 * En la edicion el tipo puede no venir; el servicio usa el del
 * canal existente. Por eso el config no se valida aqui: la
 * validacion depende del tipo final, que solo se conoce tras
 * leer la fila.
 */
const updateSchema =
    Joi.object({
        type: Joi.string()
            .valid(...TYPES),
        name: Joi.string()
            .trim()
            .min(1)
            .max(80),
        enabled: Joi.boolean(),
        /**
         * El contenido depende del tipo final, que puede venir
         * de la fila existente. Se permite cualquier clave y el
         * servicio la normaliza; sin unknown(true), stripUnknown
         * vaciaria el objeto.
         */
        config: Joi.object()
            .min(1)
            .unknown(true)
    })
        .min(1);

function validate(schema) {

    return (req, res, next) => {

        const { error, value } = schema.validate(
            req.body || {},
            {
                abortEarly: true,
                stripUnknown: true
            }
        );

        if (error) {

            return res.status(400).json({
                success: false,
                message: error.details[0].message
            });

        }

        req.body = value;

        return next();

    };

}

const validateCreateChannel = validate(createSchema);

const validateUpdateChannel = validate(updateSchema);

module.exports = {
    TYPES,
    FORMATS,
    createSchema,
    updateSchema,
    validateCreateChannel,
    validateUpdateChannel
};
