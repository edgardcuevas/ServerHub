/**
 * Pruebas del rate limiting de la autenticacion de usuarios.
 *
 * No usan PostgreSQL ni bcrypt: montan la app minima
 * necesaria con un manejador final que actua como
 * controlador. Cada caso crea su propia instancia del
 * limitador, con ventana y limite pequenos, de modo que
 * ningun caso comparte contadores con otro.
 *
 * Lo que se verifica es el CONTRATO del limitador, no el
 * de los controladores: que corta, con que mensaje, con que
 * cabeceras, y que no depende de nada que estas rutas no
 * tienen todavia (como req.user o req.agent).
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const express =
    require("express");

const request =
    require("supertest");

const {
    createAuthRateLimit,
    DEFAULT_WINDOW_MS,
    DEFAULT_LOGIN_LIMIT,
    DEFAULT_REGISTER_LIMIT,
    TOO_MANY_LOGIN_ATTEMPTS,
    TOO_MANY_REGISTER_ATTEMPTS
} = require(
    "../../../src/middlewares/" +
    "auth-rate-limit.middleware"
);

const TEST_WINDOW_MS =
    60 * 1000;

const TEST_LIMIT =
    3;

/**
 * Monta una app con una unica ruta protegida por el
 * limitador. El manejador final devuelve 201 siempre, tanto
 * si el login hubiera tenido exito como si hubiera fallado:
 * asi se comprueba que el limitador cuenta igual los dos
 * casos.
 */
function buildApp(options) {

    const app =
        express();

    app.use(
        express.json()
    );

    app.post(
        "/auth",
        createAuthRateLimit(
            options
        ),
        (req, res) => {
            res.status(201).json({
                success: true
            });
        }
    );

    return app;

}

test(
    "no depende de req.user ni de req.agent",
    async () => {

        const app =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: TEST_LIMIT
            });

        /**
         * Ni authenticate ni nada que rellene req.user o
         * req.agent se monta a proposito. Si el limitador
         * leyera alguna de las dos, este manejador no se
         * alcanzaria y la prueba fallaria.
         */
        const response =
            await request(app)
                .post("/auth")
                .send({});

        assert.equal(
            response.status,
            201
        );

        assert.equal(
            response.body.success,
            true
        );

    }
);

test(
    "permite las solicitudes hasta el limite y rechaza la que lo excede",
    async () => {

        const app =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: TEST_LIMIT
            });

        for (
            let intento = 1;
            intento <= TEST_LIMIT;
            intento += 1
        ) {

            const permitido =
                await request(app)
                    .post("/auth")
                    .send({});

            assert.equal(
                permitido.status,
                201,
                `el intento ${intento} ` +
                "debe permitirse"
            );

        }

        const rechazado =
            await request(app)
                .post("/auth")
                .send({});

        assert.equal(
            rechazado.status,
            429
        );

    }
);

test(
    "cuenta tambien las solicitudes correctas",
    async () => {

        /**
         * Un login correcto tambien revela si una contrasena
         * es la correcta, asi que no puede quedar fuera de la
         * cuota. Con limit 2, la tercera peticion debe
         * rechazarse aunque las dos anteriores fueran
         * exitosas.
         */
        const app =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: 2
            });

        for (
            let intento = 0;
            intento < 2;
            intento += 1
        ) {

            const permitido =
                await request(app)
                    .post("/auth")
                    .send({});

            assert.equal(
                permitido.status,
                201
            );

        }

        const rechazado =
            await request(app)
                .post("/auth")
                .send({});

        assert.equal(
            rechazado.status,
            429
        );

    }
);

test(
    "la respuesta 429 cumple el contrato exacto",
    async () => {

        const app =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: 1,
                message:
                    TOO_MANY_LOGIN_ATTEMPTS
            });

        await request(app)
            .post("/auth")
            .send({});

        const response =
            await request(app)
                .post("/auth")
                .send({});

        assert.equal(
            response.status,
            429
        );

        assert.equal(
            response.body.success,
            false
        );

        assert.equal(
            response.body.message,
            TOO_MANY_LOGIN_ATTEMPTS
        );

        assert.equal(
            response.body.message,
            "Demasiados intentos de inicio de sesión. " +
            "Intenta nuevamente más tarde."
        );

        /**
         * El cuerpo no debe filtrar cuanto queda, cuantos
         * intentos se hicieron ni que correo se intento.
         */
        assert.equal(
            Object.keys(response.body).length,
            2
        );

    }
);

test(
    "el mensaje por defecto es el de registro",
    async () => {

        const app =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: 1
            });

        await request(app)
            .post("/auth")
            .send({});

        const response =
            await request(app)
            .post("/auth")
            .send({});

        assert.equal(
            response.body.message,
            TOO_MANY_REGISTER_ATTEMPTS
        );

        assert.equal(
            response.body.message,
            "Demasiados intentos de registro. " +
            "Intenta nuevamente más tarde."
        );

    }
);

test(
    "incluye Retry-After y RateLimit, y no encabezados heredados",
    async () => {

        const app =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: 1
            });

        await request(app)
            .post("/auth")
            .send({});

        const response =
            await request(app)
            .post("/auth")
            .send({});

        assert.ok(
            response.headers["retry-after"],
            "debe incluir Retry-After"
        );

        assert.ok(
            response.headers["ratelimit"],
            "debe incluir RateLimit"
        );

        assert.equal(
            response.headers["x-ratelimit-limit"],
            undefined,
            "no debe usar los encabezados heredados"
        );

    }
);

test(
    "no hay estado compartido entre instancias",
    async () => {

        /**
         * Cada llamada construye su propio almacen. Dos
         * instancias no deben compartir contadores, que es lo
         * que permite que las pruebas usen una instancia por
         * caso y que los dos limitadores de las rutas
         * (login y registro) cuenten por separado.
         */
        const primera =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: 1
            });

        const segunda =
            buildApp({
                windowMs: TEST_WINDOW_MS,
                limit: 1
            });

        await request(primera)
            .post("/auth")
            .send({});

        /**
         * Agota la primera instancia.
         */
        const rechazada =
            await request(primera)
                .post("/auth")
                .send({});

        assert.equal(
            rechazada.status,
            429
        );

        /**
         * La segunda sigue intacta.
         */
        const intacta =
            await request(segunda)
                .post("/auth")
                .send({});

        assert.equal(
            intacta.status,
            201
        );

    }
);

test(
    "los valores de produccion son razonables y distintos entre si",
    async () => {

        /**
         * El login admite mas intentos que el registro: un
         * usuario puede fallar la contrasena un par de veces,
         * pero crear cuentas no admite reintentos legitimos.
         */
        assert.ok(
            DEFAULT_LOGIN_LIMIT >
            DEFAULT_REGISTER_LIMIT,
            "el login debe admitir " +
            "mas intentos que el registro"
        );

        assert.equal(
            DEFAULT_WINDOW_MS,
            15 * 60 * 1000
        );

        /**
         * Ni tan permisivo que un ataque automatizado quepa
         * en la ventana, ni tan estricto que incomode.
         */
        assert.ok(
            DEFAULT_LOGIN_LIMIT >= 5,
            "el login necesita margen para " +
            "varias personas tras una NAT"
        );

        assert.ok(
            DEFAULT_LOGIN_LIMIT <= 20,
            "mas de 20 intentos por 15 " +
            "minutos no frena un ataque"
        );

    }
);

/**
 * NO se prueba aqui que /api/auth/login y /api/auth/register
 * montan el limitador. Requiere cargar auth.routes, que
 * arrastra auth.controller -> auth.service -> config/env, y
 * config/env llama a process.exit(1) si ADMIN_SESSION_TOKEN_PEPPER
 * no cumple la politica. Un test unitario que puede matar el
 * proceso entero no es aceptable.
 *
 * La cobertura de las rutas de autenticacion corresponde a la
 * tarea 6.3 del plan, que exige la base de datos de pruebas.
 */