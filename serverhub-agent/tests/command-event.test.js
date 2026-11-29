const test = require("node:test");
const assert = require("node:assert");

const {
    crearReportador,
    MAX_EVENTOS_POR_LOTE
} = require("../src/services/command-event.service");

function crearColector() {
    const lotes = [];

    async function enviar(commandId, credentials, events) {
        lotes.push(events);
    }

    return { lotes, enviar };
}

test("cerrar envia las lineas pendientes en orden", async () => {
    const { lotes, enviar } = crearColector();
    const reportador = crearReportador(
        7,
        {},
        { enviar, intervaloMs: 10000 }
    );

    reportador.stdout("uno");
    reportador.stderr("dos");
    reportador.emitir("system", "tres");

    await reportador.cerrar();

    assert.equal(lotes.length, 1);
    assert.deepEqual(
        lotes[0].map((evento) => evento.seq),
        [1, 2, 3]
    );
    assert.deepEqual(
        lotes[0].map((evento) => evento.stream),
        ["stdout", "stderr", "system"]
    );
});

test("un lote lleno se envia sin esperar al temporizador", async () => {
    const { lotes, enviar } = crearColector();
    const reportador = crearReportador(
        8,
        {},
        { enviar, intervaloMs: 10000 }
    );

    for (let i = 0; i < MAX_EVENTOS_POR_LOTE; i += 1) {
        reportador.stdout(`linea ${i}`);
    }

    await reportador.cerrar();

    assert.equal(lotes.length, 1);
    assert.equal(lotes[0].length, MAX_EVENTOS_POR_LOTE);
});

test("los mensajes vacios no generan eventos", async () => {
    const { lotes, enviar } = crearColector();
    const reportador = crearReportador(
        9,
        {},
        { enviar, intervaloMs: 10000 }
    );

    reportador.stdout("");
    reportador.stdout(null);

    await reportador.cerrar();

    assert.equal(lotes.length, 0);
});

test("un fallo de envio no rompe el comando", async () => {
    const reportador = crearReportador(
        10,
        {},
        {
            enviar: async () => {
                throw new Error("sin red");
            },
            intervaloMs: 10000
        }
    );

    reportador.stdout("se pierde");

    await assert.doesNotReject(
        () => reportador.cerrar()
    );
});

test("no acepta eventos despues de cerrar", async () => {
    const { lotes, enviar } = crearColector();
    const reportador = crearReportador(
        11,
        {},
        { enviar, intervaloMs: 10000 }
    );

    await reportador.cerrar();

    reportador.stdout("tarde");

    await reportador.cerrar();

    assert.equal(lotes.length, 0);
});
