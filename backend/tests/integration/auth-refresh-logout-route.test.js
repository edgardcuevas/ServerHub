/**
 * RUTAS DE REFRESH Y LOGOUT.
 *
 * Recorre el flujo real: login deja cookies, refresh las
 * rota, reutilizar el token anterior revoca la familia y
 * logout borra el token y las cookies.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const bcrypt =
    require("bcrypt");

const jwt =
    require("jsonwebtoken");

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

const PASSWORD =
    "Contrasena1";

let usuario;
let hashOriginal;

function extraerCookies(respuesta) {

    const mapa = {};

    for (
        const linea of
        respuesta.headers["set-cookie"] || []
    ) {

        const [par] =
            linea.split(";");

        const corte =
            par.indexOf("=");

        if (corte > 0) {

            mapa[
                par.slice(0, corte)
            ] = par.slice(corte + 1);

        }

    }

    return mapa;

}

function cabeceraCookies(cookies) {

    return Object.entries(cookies)
        .map(
            ([nombre, valor]) =>
                `${nombre}=${valor}`
        )
        .join("; ");

}

function iniciarSesion() {

    return request(app)
        .post("/api/auth/login")
        .send({
            email: usuario.email,
            password: PASSWORD
        });

}

function refrescar(cookies, csrfToken) {

    const peticion =
        request(app)
            .post("/api/auth/refresh")
            .set(
                "Cookie",
                cabeceraCookies(cookies)
            );

    if (csrfToken) {

        peticion.set(
            "X-CSRF-Token",
            csrfToken
        );

    }

    return peticion.send({});

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    usuario =
        await createTestUser();

    hashOriginal =
        await bcrypt.hash(
            PASSWORD,
            4
        );

    await getTestPool().query(
        `
        UPDATE users
        SET password_hash = $2
        WHERE id = $1
        `,
        [usuario.id, hashOriginal]
    );

});

after(async () => {

    await cleanupTestData({
        userIds: [
            usuario.id
        ]
    });

});

test(
    "el login deja las tres cookies y no devuelve el token",
    async () => {

        const respuesta =
            await iniciarSesion();

        assert.equal(
            respuesta.status,
            200
        );

        assert.equal(
            respuesta.body.token,
            undefined
        );

        assert.equal(
            respuesta.body.user.id,
            usuario.id
        );

        assert.match(
            respuesta.body.csrfToken,
            /^[a-f0-9]{64}$/
        );

        const cookies =
            extraerCookies(respuesta);

        assert.match(
            cookies.sh_at,
            /^[A-Za-z0-9._-]+$/
        );

        assert.match(
            cookies.sh_rt,
            /^[a-f0-9]{64}$/
        );

        assert.equal(
            cookies.sh_csrf,
            respuesta.body.csrfToken
        );

        const lineas =
            respuesta.headers["set-cookie"];

        const acceso =
            lineas.find(
                linea =>
                    linea.startsWith("sh_at=")
            );

        const refresco =
            lineas.find(
                linea =>
                    linea.startsWith("sh_rt=")
            );

        const csrf =
            lineas.find(
                linea =>
                    linea.startsWith("sh_csrf=")
            );

        assert.match(acceso, /HttpOnly/i);
        assert.match(refresco, /HttpOnly/i);
        assert.doesNotMatch(csrf, /HttpOnly/i);

        const payload =
            jwt.decode(cookies.sh_at);

        assert.equal(
            payload.exp - payload.iat,
            15 * 60
        );

    }
);

test(
    "el access token de la cookie abre el perfil",
    async () => {

        const login =
            await iniciarSesion();

        const cookies =
            extraerCookies(login);

        const respuesta =
            await request(app)
                .get("/api/auth/profile")
                .set(
                    "Cookie",
                    "sh_at=" +
                    cookies.sh_at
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
    "refresh rota las cookies y reutilizar el anterior revoca la familia",
    async () => {

        const login =
            await iniciarSesion();

        const cookies =
            extraerCookies(login);

        /**
         * Sin la cabecera CSRF el middleware corta antes.
         */
        const sinCsrf =
            await refrescar(cookies);

        assert.equal(
            sinCsrf.status,
            403
        );

        const refresco =
            await refrescar(
                cookies,
                login.body.csrfToken
            );

        assert.equal(
            refresco.status,
            200
        );

        assert.equal(
            refresco.body.token,
            undefined
        );

        const nuevas =
            extraerCookies(refresco);

        assert.notEqual(
            nuevas.sh_rt,
            cookies.sh_rt
        );

        /**
         * El access token puede ser identico si se firma en
         * el mismo segundo: lo que rota de verdad es sh_rt.
         */
        assert.match(
            nuevas.sh_at,
            /^[A-Za-z0-9._-]+$/
        );

        assert.match(
            refresco.body.csrfToken,
            /^[a-f0-9]{64}$/
        );

        const perfil =
            await request(app)
                .get("/api/auth/profile")
                .set(
                    "Cookie",
                    "sh_at=" +
                    nuevas.sh_at
                );

        assert.equal(
            perfil.status,
            200
        );

        const reuso =
            await refrescar(
                cookies,
                login.body.csrfToken
            );

        assert.equal(
            reuso.status,
            401
        );

        const trasReuso =
            await refrescar(
                nuevas,
                refresco.body.csrfToken
            );

        assert.equal(
            trasReuso.status,
            401
        );

    }
);

test(
    "refresh sin cookie responde 401",
    async () => {

        const respuesta =
            await request(app)
                .post("/api/auth/refresh")
                .send({});

        assert.equal(
            respuesta.status,
            401
        );

        assert.equal(
            respuesta.body.message,
            "Refresh token inválido"
        );

    }
);

test(
    "logout borra el refresh token y las cookies",
    async () => {

        const login =
            await iniciarSesion();

        const cookies =
            extraerCookies(login);

        const salida =
            await request(app)
                .post("/api/auth/logout")
                .set(
                    "Cookie",
                    cabeceraCookies(cookies)
                )
                .set(
                    "X-CSRF-Token",
                    login.body.csrfToken
                )
                .send({});

        assert.equal(
            salida.status,
            200
        );

        const borradas =
            extraerCookies(salida);

        assert.equal(borradas.sh_at, "");
        assert.equal(borradas.sh_rt, "");
        assert.equal(borradas.sh_csrf, "");

        const intento =
            await refrescar(
                cookies,
                login.body.csrfToken
            );

        assert.equal(
            intento.status,
            401
        );

    }
);

test(
    "el endpoint csrf emite token y cookie",
    async () => {

        const respuesta =
            await request(app)
                .get("/api/auth/csrf");

        assert.equal(
            respuesta.status,
            200
        );

        assert.match(
            respuesta.body.csrfToken,
            /^[a-f0-9]{64}$/
        );

        assert.equal(
            extraerCookies(respuesta)
                .sh_csrf,
            respuesta.body.csrfToken
        );

    }
);
