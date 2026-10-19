/**
 * VALIDADOR DE REGISTRO.
 *
 * La politica de contrasena solo se aplica al registro. El
 * login no se valida para que un usuario con una clave
 * anterior siga pudiendo entrar.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    PASSWORD_MESSAGE,
    NAME_MESSAGE,
    EMAIL_MESSAGE,
    registerSchema,
    validateRegister
} = require(
    "../../../src/validators/auth.validator"
);

const VALIDO = {
    name: "Ana",
    email: "ana@serverhub.test",
    password: "Contrasena1"
};

function crearReq(body) {

    return {
        body
    };

}

function crearRes() {

    return {
        statusCode: 200,
        cuerpo: null,
        status(codigo) {
            this.statusCode = codigo;
            return this;
        },
        json(payload) {
            this.cuerpo = payload;
            return this;
        }
    };

}

function ejecutar(body) {

    const req =
        crearReq(body);

    const res =
        crearRes();

    let llamado = false;

    validateRegister(
        req,
        res,
        () => {
            llamado = true;
        }
    );

    return {
        req,
        res,
        llamado
    };

}

test(
    "un registro valido pasa y recorta el nombre",
    () => {

        const r =
            ejecutar({
                ...VALIDO,
                name: "  Ana  ",
                extra: "se descarta"
            });

        assert.equal(r.llamado, true);
        assert.equal(
            r.req.body.name,
            "Ana"
        );

        assert.equal(
            r.req.body.extra,
            undefined
        );

    }
);

test(
    "la politica de contrasena rechaza los casos debiles",
    () => {

        const invalidas = [
            "Corta1",
            "todominusculas1",
            "TODOMAYUSCULAS1",
            "SinDigitosAA",
            "",
            "a".repeat(73) + "A1"
        ];

        for (const password of invalidas) {

            const { error } =
                registerSchema.validate(
                    {
                        ...VALIDO,
                        password
                    },
                    {
                        abortEarly: true
                    }
                );

            assert.ok(
                error,
                "deberia rechazar: " +
                password.length +
                " caracteres"
            );

            assert.equal(
                error.details[0].message,
                PASSWORD_MESSAGE
            );

        }

    }
);

test(
    "el nombre y el correo tienen mensajes fijos",
    () => {

        const casos = [
            {
                campo: "name",
                valor: "A",
                mensaje: NAME_MESSAGE
            },
            {
                campo: "name",
                valor: "a".repeat(81),
                mensaje: NAME_MESSAGE
            },
            {
                campo: "name",
                valor: undefined,
                mensaje: NAME_MESSAGE
            },
            {
                campo: "email",
                valor: "no-es-correo",
                mensaje: EMAIL_MESSAGE
            },
            {
                campo: "email",
                valor: undefined,
                mensaje: EMAIL_MESSAGE
            },
            {
                campo: "email",
                valor:
                    "a".repeat(250) +
                    "@serverhub.test",
                mensaje: EMAIL_MESSAGE
            }
        ];

        for (const caso of casos) {

            const body = {
                ...VALIDO,
                [caso.campo]:
                    caso.valor
            };

            const { error } =
                registerSchema.validate(
                    body,
                    {
                        abortEarly: true
                    }
                );

            assert.ok(
                error,
                caso.campo +
                " deberia fallar"
            );

            assert.equal(
                error.details[0].message,
                caso.mensaje,
                caso.campo
            );

        }

    }
);

test(
    "el middleware responde 400 con el primer error",
    () => {

        const r =
            ejecutar({
                ...VALIDO,
                password: "debil"
            });

        assert.equal(r.llamado, false);
        assert.equal(r.res.statusCode, 400);
        assert.deepEqual(
            r.res.cuerpo,
            {
                success: false,
                message:
                    PASSWORD_MESSAGE
            }
        );

    }
);

test(
    "un cuerpo vacio responde 400 y no lanza",
    () => {

        const r =
            ejecutar(undefined);

        assert.equal(r.llamado, false);
        assert.equal(r.res.statusCode, 400);
        assert.equal(
            r.res.cuerpo.success,
            false
        );

    }
);
