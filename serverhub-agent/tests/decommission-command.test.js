const test = require("node:test");
const assert = require("node:assert/strict");

const http = require("../src/utils/http");

const decommission =
    require("../src/services/decommission.service");

let bajas = 0;

decommission.decommissionAgent = () => {
    bajas += 1;
};

const {
    executeCommand
} = require(
    "../src/services/command-executor.service"
);

const {
    ejecutarYCompletar
} = require(
    "../src/services/command-poll.service"
);

const CREDENCIALES = {
    agentToken: "agt_prueba",
    agentSecret: "secreto_prueba"
};

test.beforeEach(() => {

    bajas = 0;

});

test("DECOMMISSION devuelve la marca sin salir del proceso", async () => {

    const resultado =
        await executeCommand({
            command_type: "DECOMMISSION",
            payload: {}
        });

    assert.deepEqual(
        resultado,
        {
            success: true,
            decommission: true
        }
    );

});

test("el comando desconocido sigue fallando", async () => {

    await assert.rejects(
        executeCommand({
            command_type: "NO_EXISTE",
            payload: {}
        }),
        /Comando no soportado/
    );

});

test("reporta DECOMMISSION como COMPLETED antes de darse de baja", async (t) => {

    let payload;

    t.mock.method(http, "post", async (url, body) => {

        payload = body;

        return {
            data: {
                success: true
            }
        };

    });

    await ejecutarYCompletar(
        {
            id: 42,
            command_type: "DECOMMISSION",
            payload: {}
        },
        CREDENCIALES
    );

    assert.equal(bajas, 1);
    assert.equal(payload.commandId, 42);
    assert.equal(payload.status, "COMPLETED");
    assert.equal(
        payload.result.decommission,
        true
    );

});

test("se da de baja aunque falle el reporte del comando", async (t) => {

    t.mock.method(http, "post", async () => {

        throw new Error("sin red");

    });

    await assert.rejects(
        ejecutarYCompletar(
            {
                id: 43,
                command_type: "DECOMMISSION",
                payload: {}
            },
            CREDENCIALES
        ),
        /sin red/
    );

    assert.equal(bajas, 1);

});

test("un comando normal no da de baja al agente", async (t) => {

    t.mock.method(http, "post", async () => ({
        data: {
            success: true
        }
    }));

    await ejecutarYCompletar(
        {
            id: 44,
            command_type: "PING",
            payload: {}
        },
        CREDENCIALES
    );

    assert.equal(bajas, 0);

});
