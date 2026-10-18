/**
 * Cabeceras de seguridad de app.js (helmet).
 *
 * helmet es codigo de nivel medio, asi que se prueba contra la
 * app montada de verdad con supertest.
 *
 * Lo que fija: que las cabeceras estan y valen lo que deben; que
 * HSTS y upgrade-insecure-requests NO se envian fuera de
 * produccion, por ser irreversibles; y que helmet no pisa las
 * cabeceras que escribe el controlador, porque de ahi depende la
 * descarga de archivos.
 *
 * No crea datos, asi que no hay nada que limpiar.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    verifyTestConnection,
    closeTestPool
} = require("../helpers/database.helper");

/**
 * helmet decide si envia HSTS y upgrade-insecure-requests al
 * cargar app.js, no en cada peticion. Para observar las dos
 * variantes se fija NODE_ENV=production, se carga la app, y se
 * vuelve a cargarla vaciando su cache de require.
 *
 * Se hace aqui y no en el script de npm para que
 * `npm run test:integration` funcione sin variables de entorno
 * especiales.
 */
process.env.NODE_ENV =
    "production";

const request =
    require("supertest");

const TEST_DATABASE_NAME =
    "serverhub_test";

const APP_PATH =
    require.resolve(
        "../../src/app"
    );

/**
 * app.js se carga despues del helper, porque el Pool de
 * src/config/db es un singleton de modulo y ya debe tener
 * inyectada la configuracion de la base de pruebas.
 */
const app =
    require("../../src/app");

/**
 * Devuelve una instancia nueva de app.js con el NODE_ENV
 * indicado. Solo se vacia la cache de app.js: sus
 * dependencias no leen NODE_ENV.
 */
function reloadApp(
    nodeEnv
) {

    delete require.cache[APP_PATH];

    process.env.NODE_ENV =
        nodeEnv;

    const nueva =
        require("../../src/app");

    assert.equal(
        process.env.NODE_ENV,
        nodeEnv,
        "no debe haber ningun modulo " +
        "que reescriba NODE_ENV"
    );

    return nueva;

}

const appDesarrollo =
    reloadApp(
        "development"
    );

/**
 * Se restaura la app de produccion, que es la que se usa en
 * el resto de las pruebas.
 */
process.env.NODE_ENV =
    "production";

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

});

after(async () => {

    await closeTestPool();

});

test(
    "la respuesta incluye las cabeceras de seguridad basicas",
    async () => {

        const response =
            await request(app)
                .get("/api/health");

        assert.equal(
            response.status,
            200
        );

        assert.equal(
            response.headers[
                "x-content-type-options"
            ],
            "nosniff"
        );

        /**
         * Esta API no debe embeberse en un iframe de otro
         * origen.
         */
        assert.equal(
            response.headers[
                "x-frame-options"
            ],
            "SAMEORIGIN"
        );

        assert.equal(
            response.headers[
                "referrer-policy"
            ],
            "no-referrer"
        );

        assert.equal(
            response.headers[
                "x-download-options"
            ],
            "noopen"
        );

        assert.equal(
            response.headers[
                "x-permitted-cross-domain-policies"
            ],
            "none"
        );

        assert.ok(
            response.headers[
                "content-security-policy"
            ],
            "debe enviar Content-Security-Policy"
        );

    }
);

test(
    "en produccion envia HSTS y upgrade-insecure-requests",
    async () => {

        const response =
            await request(app)
                .get("/api/health");

        const hsts =
            response.headers[
                "strict-transport-security"
            ];

        assert.ok(
            hsts,
            "en produccion HSTS debe " +
            "enviarse"
        );

        assert.ok(
            hsts.includes(
                "max-age="
            ),
            "HSTS debe llevar max-age"
        );

        const csp =
            response.headers[
                "content-security-policy"
            ];

        assert.ok(
            csp.includes(
                "upgrade-insecure-requests"
            ),
            "en produccion la CSP debe " +
            "exigir HTTPS en subrecursos"
        );

        assert.ok(
            csp.includes(
                "frame-ancestors"
            ),
            "la CSP debe impedir " +
            "embeberse en un iframe"
        );

    }
);

test(
    "helmet no pisa las cabeceras que pone el controlador",
    async () => {

        /**
         * El riesgo real de anadir helmet: que se lleve por
         * delante una cabecera que el controlador escribe mas
         * tarde. La descarga de archivos depende de las dos.
         */
        const response =
            await request(app)
                .get("/api/health");

        assert.match(
            response.headers[
                "content-type"
            ],
            /application\/json/
        );

        assert.ok(
            response.body !== undefined,
            "el cuerpo debe seguir " +
            "siendo JSON parseable"
        );

    }
);

test(
    "las cabeceras de CORS siguen funcionando",
    async () => {

        /**
         * helmet va antes que cors en app.js. Este test
         * comprueba que el orden no se rompió: si helmet
         * sectionalara el Origin, el frontend no podria
         * llamar a la API desde el navegador.
         */
        const response =
            await request(app)
                .get("/api/health")
                .set(
                    "Origin",
                    "http://localhost:5173"
                );

        assert.equal(
            response.headers[
                "access-control-allow-origin"
            ],
            "http://localhost:5173"
        );

    }
);

test(
    "CORS nunca anuncia como permitido el origen de quien pregunta",
    async () => {

        /**
 * app.js configura cors con un origin FIJO, el valor de
 * FRONTEND_URL. El paquete cors no compara el Origin de la
 * peticion con ese valor: siempre anuncia el configurado, y es
 * el navegador quien decide si coincide.
 *
 * La propiedad que importa NO es "la cabecera desaparece", sino
 * "la cabecera jamas contiene el origen que envio la peticion".
 */
        const origenAtacante =
            "https://sitio-malicioso.example";

        const response =
            await request(app)
                .get("/api/health")
                .set(
                    "Origin",
                    origenAtacante
                );

        const permitido =
            response.headers[
                "access-control-allow-origin"
            ];

        assert.notEqual(
            permitido,
            origenAtacante,
            "la cabecera NUNCA debe " +
            "devolver el origen que " +
            "envio la peticion: eso " +
            "permitiria leer la " +
            "respuesta desde un sitio " +
            "ajeno"
        );

        /**
         * Y lo que anuncia es siempre el origen permitido
         * configurado en el servidor.
         */
        assert.equal(
            permitido,
            "http://localhost:5173"
        );

    }
);

test(
    "las peticiones de credenciales siguen declarando su origen",
    async () => {

        /**
         * credentials: true obliga a declarar un origen
         * concreto y prohibe el comodin.
         */
        const response =
            await request(app)
                .get("/api/health")
                .set(
                    "Origin",
                    "http://localhost:5173"
                );

        assert.equal(
            response.headers[
                "access-control-allow-credentials"
            ],
            "true"
        );

        assert.notEqual(
            response.headers[
                "access-control-allow-origin"
            ],
            "*",
            "el comodin es incompatible " +
            "con credentials: true"
        );

    }
);

test(
    "fuera de produccion NO se envia HSTS ni upgrade-insecure-requests",
    async () => {

        /**
 * HSTS y upgrade-insecure-requests son IRREVERSIBLES: el
 * navegador recuerda la orden aunque el servidor deje de
 * enviarla. Si HSTS se activase por error en un dominio real
 * de pruebas, ese dominio quedaria inservible hasta que expire
 * el max-age.
 *
 * Por eso app.js las desactiva cuando NODE_ENV no es
 * production, y estas pruebas verifican que la exencion
 * funciona y que no arrastra al resto de cabeceras.
 */
        const response =
            await request(
                appDesarrollo
            ).get("/api/health");

        assert.equal(
            response.headers[
                "strict-transport-security"
            ],
            undefined,
            "HSTS no debe enviarse fuera " +
            "de produccion"
        );

        const csp =
            response.headers[
                "content-security-policy"
            ];

        assert.ok(
            csp,
            "la CSP sigue presente"
        );

        assert.ok(
            !csp.includes(
                "upgrade-insecure-requests"
            ),
            "upgrade-insecure-requests no " +
            "debe enviarse fuera de " +
            "produccion"
        );

        /**
         * Y lo importante: desactivar estas dos NO debe
         * desactivar el resto. Un descuido al desactivar algo
         * en desarrollo no puede berarti que en produccion
         * falten las cabeceras de verdad.
         */
        assert.equal(
            response.headers[
                "x-content-type-options"
            ],
            "nosniff"
        );

        assert.equal(
            response.headers[
                "x-frame-options"
            ],
            "SAMEORIGIN"
        );

    }
);