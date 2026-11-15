/**
 * MIDDLEWARE DE RUTAS DE ARCHIVO.
 *
 * Defensa en profundidad: el agente es quien confina de verdad,
 * pero el backend rechaza `..` y NUL antes de encolar el comando
 * para no enviar payloads peligrosos al servidor remoto.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    validateFilePathInput
} = require(
    "../../../src/middlewares/file-path.middleware"
);

function crearRes() {

    return {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        }
    };

}

function ejecutar(body) {

    const req = { body };
    const res = crearRes();
    let siguiente = false;

    validateFilePathInput(
        req,
        res,
        () => {
            siguiente = true;
        }
    );

    return {
        res,
        siguiente
    };

}

function assertRechazo(resultado) {

    assert.equal(resultado.siguiente, false);
    assert.equal(resultado.res.statusCode, 400);
    assert.deepEqual(
        resultado.res.body,
        {
            success: false,
            code: "INVALID_PATH",
            message: "Ruta no válida"
        }
    );

}

test("rechaza traversal con .. en el campo path", () => {

    assertRechazo(
        ejecutar({
            path: "/home/usuario/../../etc/passwd"
        })
    );

});

test("rechaza traversal con .. en estilo Windows", () => {

    assertRechazo(
        ejecutar({
            path: "C:\\Users\\..\\..\\Windows\\System32"
        })
    );

});

test("rechaza traversal en cualquier campo de ruta", () => {

    for (const campo of [
        "path",
        "rootPath",
        "oldPath",
        "newPath",
        "sourcePath",
        "destinationPath",
        "filePath"
    ]) {

        assertRechazo(
            ejecutar({
                [campo]: "/srv/../etc/shadow"
            })
        );

    }

});

test("rechaza NUL en la ruta", () => {

    assertRechazo(
        ejecutar({
            path: "/srv/a\u0000b"
        })
    );

});

test("rechaza valores que no son texto", () => {

    assertRechazo(ejecutar({ path: 42 }));
    assertRechazo(ejecutar({ path: ["/srv"] }));
    assertRechazo(ejecutar({ path: { ruta: "/srv" } }));

});

test("permite la ruta vacía para que el agente use su raíz por defecto", () => {

    const resultado = ejecutar({ path: "" });

    assert.equal(resultado.siguiente, true);
    assert.equal(resultado.res.statusCode, null);

});

test("deja pasar cuando no hay campos de ruta", () => {

    const resultado = ejecutar({});

    assert.equal(resultado.siguiente, true);
    assert.equal(resultado.res.statusCode, null);

});

test("ignora campos ausentes, null o undefined", () => {

    const resultado = ejecutar({
        path: null,
        rootPath: undefined
    });

    assert.equal(resultado.siguiente, true);
    assert.equal(resultado.res.statusCode, null);

});

test("acepta rutas válidas", () => {

    const resultado = ejecutar({
        path: "/home/usuario/documentos",
        oldPath: "/home/usuario/a.txt",
        newPath: "/home/usuario/b.txt",
        sourcePath: "/home/usuario/b.txt",
        destinationPath: "/home/usuario/c.txt",
        filePath: "/home/usuario/c.txt"
    });

    assert.equal(resultado.siguiente, true);
    assert.equal(resultado.res.statusCode, null);

});

test("acepta un nombre de archivo con puntos que no es traversal", () => {

    const resultado = ejecutar({
        path: "/home/usuario/notas..final.txt"
    });

    assert.equal(resultado.siguiente, true);
    assert.equal(resultado.res.statusCode, null);

});

test("no confunde un nombre con .. embebido", () => {

    const resultado = ejecutar({
        path: "/home/usuario/..oculto/archivo.txt"
    });

    assert.equal(resultado.siguiente, true);
    assert.equal(resultado.res.statusCode, null);

});
