/**
 * Cliente HTTP del agente: JSON, descargas y failover entre la
 * URL principal y las de respaldo.
 */

const {
    test,
    afterEach
} = require("node:test");

const assert =
    require("node:assert/strict");

const config =
    require("../src/config/config.json");

const http =
    require("../src/utils/http");

const URL_PRINCIPAL =
    "http://panel.local:3000";

const URL_RESPALDO =
    "https://panel.ejemplo.com";

const original = {
    apiUrl: config.apiUrl,
    apiFallbackUrls: config.apiFallbackUrls
};

function configurar(
    principal = URL_PRINCIPAL,
    respaldos = []
) {

    config.apiUrl = principal;
    config.apiFallbackUrls = respaldos;

    http.reiniciarFailover();

}

afterEach(() => {

    config.apiUrl = original.apiUrl;
    config.apiFallbackUrls = original.apiFallbackUrls;

    http.reiniciarFailover();

});

test(
    "normaliza URLs y descarta esquemas que no son http",
    () => {

        assert.equal(
            http.normalizarUrl(" https://panel.com/ "),
            "https://panel.com"
        );

        assert.equal(
            http.normalizarUrl("ftp://panel.com"),
            null
        );

        assert.equal(
            http.normalizarUrl(""),
            null
        );

    }
);

test(
    "listaUrls usa la principal y deduplica respaldos",
    () => {

        configurar(
            URL_PRINCIPAL,
            [
                `${URL_PRINCIPAL}/`,
                URL_RESPALDO
            ]
        );

        assert.deepEqual(
            http.listaUrls(),
            [URL_PRINCIPAL, URL_RESPALDO]
        );

    }
);

test(
    "si la principal no responde usa el respaldo",
    async (t) => {

        configurar(
            URL_PRINCIPAL,
            [URL_RESPALDO]
        );

        const llamadas = [];

        t.mock.method(
            globalThis,
            "fetch",
            async (url) => {

                llamadas.push(url);

                if (url.startsWith(URL_PRINCIPAL)) {

                    throw new TypeError(
                        "fetch failed"
                    );

                }

                return new Response(
                    JSON.stringify({
                        success: true
                    }),
                    {
                        status: 200,
                        headers: {
                            "Content-Type":
                                "application/json"
                        }
                    }
                );

            }
        );

        const respuesta =
            await http.post(
                "/api/agent/heartbeat",
                { hola: 1 }
            );

        assert.deepEqual(
            respuesta.data,
            { success: true }
        );

        assert.deepEqual(
            llamadas,
            [
                `${URL_PRINCIPAL}/api/agent/heartbeat`,
                `${URL_RESPALDO}/api/agent/heartbeat`
            ]
        );

    }
);

test(
    "un 401 no se reintenta contra el respaldo",
    async (t) => {

        configurar(
            URL_PRINCIPAL,
            [URL_RESPALDO]
        );

        let llamadas = 0;

        t.mock.method(
            globalThis,
            "fetch",
            async () => {

                llamadas += 1;

                return new Response(
                    JSON.stringify({
                        message:
                            "Agent token inválido"
                    }),
                    { status: 401 }
                );

            }
        );

        await assert.rejects(
            http.post(
                "/api/agent/heartbeat",
                {}
            ),
            (error) => {

                assert.equal(
                    error.response.status,
                    401
                );

                assert.equal(
                    error.response.data.message,
                    "Agent token inválido"
                );

                return true;

            }
        );

        assert.equal(llamadas, 1);

    }
);

test(
    "un 503 del proxy prueba la siguiente URL",
    async (t) => {

        configurar(
            URL_PRINCIPAL,
            [URL_RESPALDO]
        );

        t.mock.method(
            globalThis,
            "fetch",
            async (url) => {

                if (url.startsWith(URL_PRINCIPAL)) {

                    return new Response(
                        "sin backend",
                        { status: 503 }
                    );

                }

                return new Response(
                    JSON.stringify({
                        ok: true
                    }),
                    { status: 200 }
                );

            }
        );

        const respuesta =
            await http.get("/api/agent/bootstrap");

        assert.deepEqual(
            respuesta.data,
            { ok: true }
        );

    }
);

test(
    "serializa el cuerpo como JSON y lo marca",
    async (t) => {

        configurar();

        let recibido;

        t.mock.method(
            globalThis,
            "fetch",
            async (url, init) => {

                recibido = init;

                return new Response(
                    "{}",
                    { status: 200 }
                );

            }
        );

        await http.post(
            "/api/agent/stats",
            { cpu: 1 }
        );

        assert.equal(
            recibido.headers["Content-Type"],
            "application/json"
        );

        assert.equal(
            recibido.body,
            JSON.stringify({ cpu: 1 })
        );

    }
);

test(
    "rechaza respuestas que superan el maximo",
    async (t) => {

        configurar();

        t.mock.method(
            globalThis,
            "fetch",
            async () => new Response(
                "1234567890",
                {
                    status: 200,
                    headers: {
                        "Content-Length": "10"
                    }
                }
            )
        );

        await assert.rejects(
            http.get(
                "/api/agent/releases/paquete.tar.gz",
                {
                    responseType: "arraybuffer",
                    maxContentLength: 5
                }
            ),
            (error) =>
                error.code === "MAX_CONTENT_LENGTH"
        );

    }
);

test(
    "si todas las URLs fallan lanza el ultimo error",
    async (t) => {

        configurar(
            URL_PRINCIPAL,
            [URL_RESPALDO]
        );

        t.mock.method(
            globalThis,
            "fetch",
            async () => {

                throw new TypeError(
                    "fetch failed"
                );

            }
        );

        await assert.rejects(
            http.get("/api/agent/bootstrap"),
            /fetch failed/
        );

    }
);
