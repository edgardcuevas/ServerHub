const Joi = require("joi");

const createWindowSchema =
    Joi.object({
        startsAt: Joi.date()
            .iso()
            .required()
            .messages({
                "date.format":
                    "La fecha de inicio no es válida",
                "any.required":
                    "La fecha de inicio es obligatoria"
            }),
        endsAt: Joi.date()
            .iso()
            .required()
            .messages({
                "date.format":
                    "La fecha de fin no es válida",
                "any.required":
                    "La fecha de fin es obligatoria"
            }),
        reason: Joi.string()
            .trim()
            .allow("", null)
            .max(200)
    });

function validateCreateWindow(req, res, next) {

    const { error, value } = createWindowSchema.validate(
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

}

module.exports = {
    createWindowSchema,
    validateCreateWindow
};
