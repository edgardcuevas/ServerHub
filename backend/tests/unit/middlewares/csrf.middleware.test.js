/**
 * MIDDLEWARE CSRF.
 *
 * Doble envio: la cookie `sh_csrf` viaja sola con el
 * navegador y el token de la cabecera solo lo conoce el
 * frontend. Solo se exige cuando hay cookie de sesion.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

process.env.DOTENV_CONFIG_QUIET = "true";

process.env.ADMIN_SESSION_TOKEN_PEPPER =
    "9f86d081884c7d659a2feaa0c55ad015" +
    "a3bf4f1b2b0b822cd15d6c15b0f00a08";

process.env.REFRESH_TOKEN_PEPPER =
    "2c7e4a9f1b6d8035af27c9e4b1d08a63" +
    "5e2b7f9a1c4d8e306b5a7c9e2f1d4a60";

const {
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    opcionesCsrfToken
} = require(
    "../../../src/utils/cookie.util"
);

const {
    INVALID_CSRF_MESSAGE,
    generateCsrfToken,
    setCsrfCookie,
    clearCsrfCookie,
    csrfProtection
} = require(
    "../../../src/middlewares/csrf.middleware"
);

function crearReq({
    method = "POST",
    cookies = {},
    headers = {}
} = {}) {

    return {
        method,
        cookies,
        get(nombre) {
            return headers[
                String(nombre)
                    .toLowerCase()
            ];
        }
    };

}

function crearRes() {

    return {
        statusCode: 200,
        cuerpo: null,
        cookies: [],
        borradas: [],
        status(codigo) {
            this.statusCode = codigo;
            return this;
        },
        json(payload) {
            this.cuerpo = payload;
            return this;
        },
        cookie(nombre, valor, opciones) {
            this.cookies.push({
                nombre,
                valor,
                opciones
            });
            return this;
        },
        clearCookie(nombre, opciones) {
            this.borradas.push({
                nombre,
                opciones
            });
            return this;
        }
    };

}

function ejecutar(req) {

    const res =
        crearRes();

    let llamado = false;

    csrfProtection(
        req,
        res,
        () => {
            llamado = true;
        }
    );

    return {
        res,
        llamado
    };

}

test(
    "los metodos seguros no piden token",
    () => {

        for (
            const method of [
                "GET",
                "HEAD",
                "OPTIONS"
            ]
        ) {

            const r =
                ejecutar(
                    crearReq({
                        method,
                        cookies: {
                            sh_at: "x"
                        }
                    })
                );

            assert.equal(
                r.llamado,
                true,
                method + " debe pasar"
            );

        }

    }
);

test(
    "sin cookie de sesion pasa, porque no hay CSRF posible",
    () => {

        const r =
            ejecutar(
                crearReq({
                    headers: {
                        authorization:
                            "Bearer abc"
                    }
                })
            );

        assert.equal(r.llamado, true);

    }
);

test(
    "con cookie de sesion exige cabecera y cookie CSRF",
    () => {

        const casos = [
            {
                nombre: "solo sh_at",
                cookies: { sh_at: "a" },
                headers: {}
            },
            {
                nombre: "solo sh_rt",
                cookies: { sh_rt: "a" },
                headers: {}
            },
            {
                nombre:
                    "cookie csrf sin cabecera",
                cookies: {
                    sh_at: "a",
                    sh_csrf: "tok"
                },
                headers: {}
            },
            {
                nombre: "cabecera sin cookie",
                cookies: { sh_at: "a" },
                headers: {
                    "x-csrf-token": "tok"
                }
            },
            {
                nombre: "valores distintos",
                cookies: {
                    sh_at: "a",
                    sh_csrf: "tok1"
                },
                headers: {
                    "x-csrf-token": "tok2"
                }
            },
            {
                nombre:
                    "longitudes distintas",
                cookies: {
                    sh_at: "a",
                    sh_csrf: "corto"
                },
                headers: {
                    "x-csrf-token":
                        "mucho-mas-largo"
                }
            }
        ];

        for (const caso of casos) {

            const r =
                ejecutar(
                    crearReq({
                        cookies: caso.cookies,
                        headers: caso.headers
                    })
                );

            assert.equal(
                r.llamado,
                false,
                caso.nombre +
                " debe bloquearse"
            );

            assert.equal(
                r.res.statusCode,
                403,
                caso.nombre
            );

            assert.deepEqual(
                r.res.cuerpo,
                {
                    success: false,
                    message:
                        INVALID_CSRF_MESSAGE
                },
                caso.nombre
            );

        }

    }
);

test(
    "con cookie y cabecera iguales pasa",
    () => {

        const token =
            generateCsrfToken();

        const r =
            ejecutar(
                crearReq({
                    cookies: {
                        sh_at: "a",
                        [CSRF_COOKIE_NAME]:
                            token
                    },
                    headers: {
                        [CSRF_HEADER_NAME
                            .toLowerCase()]:
                            token
                    }
                })
            );

        assert.equal(r.llamado, true);
        assert.equal(r.res.statusCode, 200);

    }
);

test(
    "generateCsrfToken produce 64 hex distintos",
    () => {

        const a =
            generateCsrfToken();

        const b =
            generateCsrfToken();

        assert.match(a, /^[a-f0-9]{64}$/);
        assert.notEqual(a, b);

    }
);

test(
    "setCsrfCookie no es httpOnly y clearCsrfCookie respeta los atributos",
    () => {

        const res =
            crearRes();

        setCsrfCookie(
            res,
            "a".repeat(64)
        );

        clearCsrfCookie(res);

        assert.equal(
            res.cookies.length,
            1
        );

        assert.equal(
            res.cookies[0].nombre,
            CSRF_COOKIE_NAME
        );

        assert.equal(
            res.cookies[0].opciones
                .httpOnly,
            false
        );

        assert.equal(
            res.cookies[0].opciones.path,
            "/"
        );

        assert.equal(
            res.borradas.length,
            1
        );

        assert.equal(
            res.borradas[0].opciones
                .path,
            "/"
        );

        assert.equal(
            res.borradas[0].opciones
                .sameSite,
            res.cookies[0].opciones
                .sameSite
        );

    }
);

test(
    "sameSite=none fuerza secure",
    () => {

        const moduloEnv =
            require.resolve(
                "../../../src/config/env"
            );

        const moduloCookies =
            require.resolve(
                "../../../src/utils/cookie.util"
            );

        const previos = {
            samesite:
                process.env.COOKIE_SAMESITE,
            secure:
                process.env.COOKIE_SECURE
        };

        delete require.cache[moduloEnv];
        delete require.cache[moduloCookies];

        process.env.COOKIE_SAMESITE = "none";
        process.env.COOKIE_SECURE = "false";

        try {

            const cookies =
                require(moduloCookies);

            assert.equal(
                cookies.opcionesCsrfToken()
                    .secure,
                true
            );

        } finally {

            process.env.COOKIE_SAMESITE =
                previos.samesite;
            process.env.COOKIE_SECURE =
                previos.secure;

            delete require.cache[moduloEnv];
            delete require.cache[moduloCookies];

        }

    }
);

test(
    "opcionesCsrfToken expone los atributos base",
    () => {

        const opciones =
            opcionesCsrfToken();

        assert.equal(opciones.path, "/");
        assert.equal(
            opciones.httpOnly,
            false
        );

    }
);
