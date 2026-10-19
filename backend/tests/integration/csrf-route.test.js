/**
 * CSRF montado en la app real.
 *
 * Comprueba que el middleware esta en la cadena: una peticion
 * de escritura que trae cookie de sesion pero no el token
 * responde 403, y con el token sigue su curso (y falla por
 * credenciales, no por CSRF).
 */

const {
    test,
    before
} = require("node:test");

const assert =
    require("node:assert/strict");

const request =
    require("supertest");

const {
    verifyTestConnection
} = require(
    "../helpers/database.helper"
);

const app =
    require("../../src/app");

const {
    INVALID_CSRF_MESSAGE
} = require(
    "../../src/middlewares/csrf.middleware"
);

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

});

test(
    "un metodo seguro con cookie de sesion pasa",
    async () => {

        const respuesta =
            await request(app)
                .get("/api/health")
                .set(
                    "Cookie",
                    "sh_at=algo"
                );

        assert.notEqual(
            respuesta.status,
            403
        );

    }
);

test(
    "escritura con cookie de sesion y sin token da 403",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .set(
                    "Cookie",
                    "sh_at=algo"
                )
                .send({
                    email:
                        "nadie@serverhub.test",
                    password: "x"
                });

        assert.equal(
            respuesta.status,
            403
        );

        assert.deepEqual(
            respuesta.body,
            {
                success: false,
                message:
                    INVALID_CSRF_MESSAGE
            }
        );

    }
);

test(
    "la cookie de refresco sola tambien exige el token",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .set(
                    "Cookie",
                    "sh_rt=algo"
                )
                .set(
                    "X-CSRF-Token",
                    "algo"
                )
                .send({});

        assert.equal(
            respuesta.status,
            403
        );

    }
);

test(
    "con cookie y cabecera iguales el CSRF no bloquea",
    async () => {

        const token =
            "a".repeat(64);

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .set(
                    "Cookie",
                    "sh_at=algo; sh_csrf=" +
                    token
                )
                .set(
                    "X-CSRF-Token",
                    token
                )
                .send({
                    email:
                        "nadie@serverhub.test",
                    password: "x"
                });

        assert.notEqual(
            respuesta.status,
            403
        );

        assert.equal(
            respuesta.status,
            401
        );

    }
);

test(
    "sin cookies de sesion no se pide token",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .send({
                    email:
                        "nadie@serverhub.test",
                    password: "x"
                });

        assert.notEqual(
            respuesta.status,
            403
        );

    }
);
