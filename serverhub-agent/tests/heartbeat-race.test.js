const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const http = require("../src/utils/http");

const credentialsPath = path.join(
    fs.mkdtempSync(
        path.join(os.tmpdir(), "shub-heartbeat-")
    ),
    "credentials.json"
);

process.env.SERVERHUB_CREDENTIALS_PATH =
    credentialsPath;

const {
    saveCredentials
} = require("../src/services/credentials.service");

const decommission =
    require("../src/services/decommission.service");

let bajas = 0;

decommission.decommissionAgent = () => {
    bajas += 1;
};

const {
    enviarHeartbeat
} = require("../src/services/heartbeat.service");

const {
    renovarToken,
    getRenovacionEnCurso
} = require("../src/services/token-refresh.service");

function error401() {

    const error = new Error(
        "Request failed with status code 401"
    );

    error.response = {
        status: 401,
        data: {
            message: "Agent token inválido"
        }
    };

    return error;

}

function errorDeRed() {

    return new Error(
        "connect ECONNREFUSED 127.0.0.1:3000"
    );

}

test.beforeEach(() => {

    bajas = 0;

    saveCredentials(
        "agt_viejo",
        "secreto_viejo"
    );

});

test.after(() => {

    fs.rmSync(
        path.dirname(credentialsPath),
        { recursive: true, force: true }
    );

});

test("un 401 con el token viejo reintenta si el refresh ya rotó el token", async (t) => {

    let llamadas = 0;

    t.mock.method(http, "post", async (url, body, options) => {

        llamadas += 1;

        if (llamadas === 1) {

            saveCredentials(
                "agt_nuevo",
                "secreto_nuevo"
            );

            throw error401();

        }

        assert.equal(
            options.headers["X-Agent-Token"],
            "agt_nuevo"
        );

        return { data: {} };

    });

    await enviarHeartbeat();

    assert.equal(llamadas, 2);
    assert.equal(bajas, 0);

});

test("un 401 con el token actual da de baja al agente", async (t) => {

    let llamadas = 0;

    t.mock.method(http, "post", async () => {

        llamadas += 1;
        throw error401();

    });

    await enviarHeartbeat();

    assert.equal(llamadas, 1);
    assert.equal(bajas, 1);

});

test("un error de red no da de baja al agente", async (t) => {

    let llamadas = 0;

    t.mock.method(http, "post", async () => {

        llamadas += 1;
        throw errorDeRed();

    });

    await enviarHeartbeat();

    assert.equal(llamadas, 1);
    assert.equal(bajas, 0);

});

test("espera la renovación en curso y reintenta con el token nuevo", async (t) => {

    let resolverRefresh;
    let llamadasHeartbeat = 0;

    const refreshPendiente =
        new Promise((resolve) => {
            resolverRefresh = resolve;
        });

    t.mock.method(http, "post", async (url) => {

        if (url.endsWith("/refresh-token")) {
            return refreshPendiente;
        }

        llamadasHeartbeat += 1;

        if (llamadasHeartbeat === 1) {
            throw error401();
        }

        return { data: {} };

    });

    const refresh = renovarToken();

    const heartbeat = enviarHeartbeat();

    await new Promise((resolve) => setImmediate(resolve));

    resolverRefresh({
        data: {
            agentToken: "agt_nuevo",
            agentSecret: "secreto_nuevo"
        }
    });

    await refresh;
    await heartbeat;

    assert.equal(llamadasHeartbeat, 2);
    assert.equal(bajas, 0);
    assert.equal(getRenovacionEnCurso(), null);

});

test("una renovación fallida por red no da de baja al agente", async (t) => {

    let resolverRefresh;
    let llamadasHeartbeat = 0;

    const refreshPendiente =
        new Promise((resolve, reject) => {
            resolverRefresh = reject;
        });

    t.mock.method(http, "post", async (url) => {

        if (url.endsWith("/refresh-token")) {
            return refreshPendiente;
        }

        llamadasHeartbeat += 1;
        throw error401();

    });

    const refresh = renovarToken();

    refresh.catch(() => {});

    const heartbeat = enviarHeartbeat();

    await new Promise((resolve) => setImmediate(resolve));

    resolverRefresh(errorDeRed());

    await heartbeat;

    assert.equal(llamadasHeartbeat, 1);
    assert.equal(bajas, 0);

});

test("una renovación rechazada con 401 sí da de baja al agente", async (t) => {

    let llamadasHeartbeat = 0;

    t.mock.method(http, "post", async (url) => {

        if (url.endsWith("/refresh-token")) {
            throw error401();
        }

        llamadasHeartbeat += 1;
        throw error401();

    });

    const refresh = renovarToken();

    refresh.catch(() => {});

    await enviarHeartbeat();

    assert.equal(llamadasHeartbeat, 1);
    assert.equal(bajas, 1);

});

test("dos renovaciones concurrentes comparten una sola petición", async (t) => {

    let llamadas = 0;

    t.mock.method(http, "post", async () => {

        llamadas += 1;

        await new Promise((resolve) => setTimeout(resolve, 20));

        return {
            data: {
                agentToken: "agt_nuevo",
                agentSecret: "secreto_nuevo"
            }
        };

    });

    const [primera, segunda] =
        await Promise.all([
            renovarToken(),
            renovarToken()
        ]);

    assert.equal(llamadas, 1);
    assert.equal(
        primera.agentToken,
        segunda.agentToken
    );
    assert.equal(getRenovacionEnCurso(), null);

});
