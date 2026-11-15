const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
    listarArchivos,
    buscarArchivos,
    leerArchivo,
    escribirArchivo,
    crearCarpeta,
    renombrar,
    eliminar,
    mover
} = require("../src/services/file.service");

const {
    streamDownload,
    streamUpload
} = require("../src/services/transfer.service");

const ROOTS_ENV = "SERVERHUB_FILE_ROOTS";
const originalRoots = process.env[ROOTS_ENV];

let root;
let outside;

test.before(() => {

    root = fs.mkdtempSync(
        path.join(os.tmpdir(), "shub-files-")
    );

    outside = fs.mkdtempSync(
        path.join(os.tmpdir(), "shub-files-out-")
    );

    fs.writeFileSync(
        path.join(outside, "secret.txt"),
        "secret"
    );

    process.env[ROOTS_ENV] = root;

});

test.after(() => {

    if (originalRoots === undefined) {
        delete process.env[ROOTS_ENV];
    } else {
        process.env[ROOTS_ENV] = originalRoots;
    }

    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });

});

test("listarArchivos rechaza una ruta fuera de la raíz", async () => {

    await assert.rejects(
        listarArchivos(outside),
        /Ruta fuera del directorio permitido/
    );

});

test("buscarArchivos rechaza una raíz fuera del directorio permitido", async () => {

    await assert.rejects(
        buscarArchivos(outside, "secret"),
        /Ruta fuera del directorio permitido/
    );

});

test("leerArchivo rechaza traversal con ..", async () => {

    await assert.rejects(
        leerArchivo(
            `${root}${path.sep}..${path.sep}etc${path.sep}passwd`
        ),
        /Ruta no permitida/
    );

});

test("leerArchivo rechaza una ruta absoluta fuera", async () => {

    await assert.rejects(
        leerArchivo(
            path.join(outside, "secret.txt")
        ),
        /Ruta fuera del directorio permitido/
    );

});

test("escribirArchivo rechaza un destino fuera", async () => {

    await assert.rejects(
        escribirArchivo(
            path.join(outside, "evil.txt"),
            Buffer.from("evil").toString("base64")
        ),
        /Ruta fuera del directorio permitido/
    );

    assert.equal(
        fs.existsSync(path.join(outside, "evil.txt")),
        false
    );

});

test("crearCarpeta rechaza un destino fuera", async () => {

    await assert.rejects(
        crearCarpeta(
            path.join(outside, "evil-dir")
        ),
        /Ruta fuera del directorio permitido/
    );

});

test("renombrar rechaza un destino fuera", async () => {

    fs.writeFileSync(
        path.join(root, "origen.txt"),
        "origen"
    );

    await assert.rejects(
        renombrar(
            path.join(root, "origen.txt"),
            path.join(outside, "robado.txt")
        ),
        /Ruta fuera del directorio permitido/
    );

});

test("mover rechaza un destino fuera", async () => {

    fs.writeFileSync(
        path.join(root, "mover.txt"),
        "mover"
    );

    await assert.rejects(
        mover(
            path.join(root, "mover.txt"),
            path.join(outside, "robado.txt")
        ),
        /Ruta fuera del directorio permitido/
    );

});

test("eliminar rechaza una ruta fuera", async () => {

    await assert.rejects(
        eliminar(
            path.join(outside, "secret.txt")
        ),
        /Ruta fuera del directorio permitido/
    );

    assert.equal(
        fs.existsSync(path.join(outside, "secret.txt")),
        true
    );

});

test("streamDownload rechaza traversal antes de abrir el archivo", async () => {

    await assert.rejects(
        streamDownload(
            "transfer-1",
            `${root}${path.sep}..${path.sep}etc${path.sep}passwd`
        ),
        /Ruta no permitida/
    );

});

test("streamUpload rechaza un destino fuera antes de contactar al backend", async () => {

    await assert.rejects(
        streamUpload(
            "transfer-1",
            path.join(outside, "evil.bin")
        ),
        /Ruta fuera del directorio permitido/
    );

    assert.equal(
        fs.existsSync(path.join(outside, "evil.bin")),
        false
    );

});

test("las operaciones dentro de la raíz siguen funcionando", async () => {

    const created = await crearCarpeta(
        path.join(root, "docs")
    );

    assert.equal(created.success, true);

    const written = await escribirArchivo(
        path.join(root, "docs", "a.txt"),
        Buffer.from("hola").toString("base64")
    );

    assert.equal(written.success, true);

    const read = await leerArchivo(
        path.join(root, "docs", "a.txt")
    );

    assert.equal(
        Buffer.from(read.content, "base64").toString("utf8"),
        "hola"
    );

    const renamed = await renombrar(
        path.join(root, "docs", "a.txt"),
        path.join(root, "docs", "b.txt")
    );

    assert.equal(renamed.success, true);

    const moved = await mover(
        path.join(root, "docs", "b.txt"),
        path.join(root, "b.txt")
    );

    assert.equal(moved.success, true);

    const found = await buscarArchivos(
        root,
        "b.txt",
        10
    );

    assert.equal(found.count, 1);

    const listing = await listarArchivos(root);

    assert.ok(
        listing.items.some(
            (item) => item.name === "b.txt"
        )
    );

    const deleted = await eliminar(
        path.join(root, "b.txt")
    );

    assert.equal(deleted.success, true);

});
