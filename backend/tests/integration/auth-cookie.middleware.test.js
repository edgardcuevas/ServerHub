/**
 * AUTENTICACION POR COOKIE CON FALLBACK A BEARER.
 *
 * El token se firma en la prueba con el JWT_SECRET real, sin
 * depender de la forma de la respuesta de login (que cambia
 * en 2.2b).
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const jwt =
    require("jsonwebtoken");

const request =
    require("supertest");

const {
    verifyTestConnection,
    createTestUser,
    cleanupTestData
} = require(
    "../helpers/database.helper"
);

const app =
    require("../../src/app");

const {
    JWT_SECRET
} = require(
    "../../src/config/env"
);

let usuario;

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    usuario =
        await createTestUser();

});

after(async () => {

    await cleanupTestData({
        userIds: [
            usuario.id
        ]
    });

});

function firmarToken(user) {

    return jwt.sign(
        {
            id: user.id,
            email: user.email
        },
        JWT_SECRET,
        {
            expiresIn: "15m"
        }
    );

}

test(
    "el perfil funciona con la cabecera Bearer de siempre",
    async () => {

        const token =
            firmarToken(usuario);

        const respuesta =
            await request(app)
                .get("/api/auth/profile")
                .set(
                    "Authorization",
                    "Bearer " + token
                );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.user.id,
            usuario.id
        );

    }
);

test(
    "el perfil funciona con la cookie httpOnly",
    async () => {

        const token =
            firmarToken(usuario);

        const respuesta =
            await request(app)
                .get("/api/auth/profile")
                .set(
                    "Cookie",
                    "sh_at=" + token
                );

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.user.id,
            usuario.id
        );

    }
);

test(
    "la cookie tiene prioridad sobre la cabecera",
    async () => {

        const token =
            firmarToken(usuario);

        const respuesta =
            await request(app)
                .get("/api/auth/profile")
                .set(
                    "Cookie",
                    "sh_at=no-es-un-jwt"
                )
                .set(
                    "Authorization",
                    "Bearer " + token
                );

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Token inválido"
        );

    }
);

test(
    "sin credenciales responde Token requerido",
    async () => {

        const respuesta =
            await request(app)
                .get("/api/auth/profile");

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Token requerido"
        );

    }
);

test(
    "una cabecera mal formada no rompe la autenticacion por cookie",
    async () => {

        const token =
            firmarToken(usuario);

        const respuesta =
            await request(app)
                .get("/api/auth/profile")
                .set(
                    "Cookie",
                    "sh_at=" + token
                )
                .set(
                    "Authorization",
                    "Bearer"
                );

        assert.equal(
            respuesta.status,
            200
        );

    }
);
