/**
 * VALIDADOR DE REGISTRO MONTADO EN LA RUTA.
 *
 * Comprueba el status y el cuerpo reales, que no se cree el
 * usuario cuando la validacion falla, y que un usuario con
 * una contrasena anterior a la politica siga pudiendo
 * iniciar sesion.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const crypto =
    require("node:crypto");

const bcrypt =
    require("bcrypt");

const request =
    require("supertest");

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    cleanupTestData
} = require(
    "../helpers/database.helper"
);

const app =
    require("../../src/app");

const {
    PASSWORD_MESSAGE
} = require(
    "../../src/validators/auth.validator"
);

const usuariosCreados = [];

function emailUnico() {

    return (
        "validator-" +
        crypto.randomUUID()
            .slice(0, 8) +
        "@serverhub.test"
    );

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

});

after(async () => {

    await cleanupTestData({
        userIds: usuariosCreados
    });

});

test(
    "una contrasena debil da 400 y no crea el usuario",
    async () => {

        const email =
            emailUnico();

        const respuesta =
            await request(app)
                .post("/api/auth/register")
                .send({
                    name: "Debil",
                    email,
                    password: "debil"
                });

        assert.equal(
            respuesta.status,
            400
        );

        assert.deepEqual(
            respuesta.body,
            {
                success: false,
                message:
                    PASSWORD_MESSAGE
            }
        );

        const filas =
            await getTestPool().query(
                `
                SELECT COUNT(*)::int AS total
                FROM users
                WHERE email = $1
                `,
                [email]
            );

        assert.equal(
            filas.rows[0].total,
            0
        );

    }
);

test(
    "un correo invalido da 400",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/auth/register")
                .send({
                    name: "Correo",
                    email: "no-es-correo",
                    password: "Contrasena1"
                });

        assert.equal(
            respuesta.status,
            400
        );

        assert.equal(
            respuesta.body.success,
            false
        );

    }
);

test(
    "un registro valido sigue devolviendo 201",
    async () => {

        const email =
            emailUnico();

        const respuesta =
            await request(app)
                .post("/api/auth/register")
                .send({
                    name: "Valida",
                    email,
                    password: "Contrasena1"
                });

        assert.equal(
            respuesta.status,
            201
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        assert.equal(
            respuesta.body.user.email,
            email
        );

        usuariosCreados.push(
            respuesta.body.user.id
        );

    }
);

test(
    "un usuario con contrasena anterior a la politica puede entrar",
    async () => {

        const user =
            await createTestUser();

        usuariosCreados.push(user.id);

        const hash =
            await bcrypt.hash(
                "corta",
                4
            );

        await getTestPool().query(
            `
            UPDATE users
            SET password_hash = $2
            WHERE id = $1
            `,
            [user.id, hash]
        );

        const respuesta =
            await request(app)
                .post("/api/auth/login")
                .send({
                    email: user.email,
                    password: "corta"
                });

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        assert.equal(
            respuesta.body.token,
            undefined
        );

        assert.equal(
            respuesta.body.user.id,
            user.id
        );

        const cookies =
            respuesta.headers["set-cookie"]
                .join(";");

        assert.match(cookies, /sh_at=/);
        assert.match(cookies, /sh_rt=/);
        assert.match(cookies, /sh_csrf=/);

    }
);
