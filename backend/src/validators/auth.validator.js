const Joi = require("joi");

const PASSWORD_MESSAGE =
    "La contraseña debe tener al menos 10 caracteres, " +
    "una mayúscula, una minúscula y un número";

const NAME_MESSAGE =
    "El nombre debe tener entre 2 y 80 caracteres";

const EMAIL_MESSAGE =
    "El correo no es válido";

/**
 * El maximo de 72 caracteres es el limite de bcrypt: lo que
 * pase de ahi se ignora al hashear y daria una falsa
 * sensacion de seguridad.
 */
const passwordSchema =
    Joi.string()
        .min(10)
        .max(72)
        .pattern(/[a-z]/, "minuscula")
        .pattern(/[A-Z]/, "mayuscula")
        .pattern(/[0-9]/, "digito")
        .required()
        .messages({
            "string.base":
                PASSWORD_MESSAGE,
            "string.empty":
                PASSWORD_MESSAGE,
            "string.min":
                PASSWORD_MESSAGE,
            "string.max":
                PASSWORD_MESSAGE,
            "string.pattern.name":
                PASSWORD_MESSAGE,
            "any.required":
                PASSWORD_MESSAGE
        });

const registerSchema =
    Joi.object({
        name: Joi.string()
            .trim()
            .min(2)
            .max(80)
            .required()
            .messages({
                "string.base":
                    NAME_MESSAGE,
                "string.empty":
                    NAME_MESSAGE,
                "string.min":
                    NAME_MESSAGE,
                "string.max":
                    NAME_MESSAGE,
                "any.required":
                    NAME_MESSAGE
            }),
        email: Joi.string()
            .trim()
            .email({
                tlds: {
                    allow: false
                }
            })
            .max(254)
            .required()
            .messages({
                "string.base":
                    EMAIL_MESSAGE,
                "string.empty":
                    EMAIL_MESSAGE,
                "string.email":
                    EMAIL_MESSAGE,
                "string.max":
                    EMAIL_MESSAGE,
                "any.required":
                    EMAIL_MESSAGE
            }),
        password: passwordSchema
    });

/**
 * Solo se valida el registro: un usuario existente puede
 * tener una contrasena anterior a la politica y debe poder
 * seguir entrando. Las claves desconocidas se descartan para
 * no romper clientes que envian campos de mas.
 */
function validateRegister(req, res, next) {

    const { error, value } =
        registerSchema.validate(
            req.body || {},
            {
                abortEarly: true,
                stripUnknown: true
            }
        );

    if (error) {

        return res.status(400).json({
            success: false,
            message:
                error.details[0].message
        });

    }

    req.body = value;

    return next();

}

module.exports = {
    PASSWORD_MESSAGE,
    NAME_MESSAGE,
    EMAIL_MESSAGE,
    registerSchema,
    validateRegister
};
