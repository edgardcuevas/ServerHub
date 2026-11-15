const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
    resolveSafePath,
    getDefaultRoot,
    PathSecurityError
} = require("../src/utils/path-safety");

const ROOTS_ENV = "SERVERHUB_FILE_ROOTS";
const originalRoots = process.env[ROOTS_ENV];

let root;

test.before(() => {

    root = fs.mkdtempSync(
        path.join(os.tmpdir(), "shub-path-")
    );

    fs.mkdirSync(path.join(root, "sub"));
    fs.writeFileSync(
        path.join(root, "inside.txt"),
        "inside"
    );
    fs.writeFileSync(
        path.join(root, "sub", "nested.txt"),
        "nested"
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

});

test("rechaza traversal con .. en POSIX", async () => {

    await assert.rejects(
        resolveSafePath(
            `${root}${path.sep}..${path.sep}etc${path.sep}passwd`
        ),
        (error) =>
            error instanceof PathSecurityError &&
            error.code === "INVALID_PATH"
    );

});

test("rechaza traversal con .. en estilo Windows", async () => {

    await assert.rejects(
        resolveSafePath("..\\..\\etc\\passwd"),
        PathSecurityError
    );

});

test("rechaza NUL en la ruta", async () => {

    await assert.rejects(
        resolveSafePath(`${root}${path.sep}a\0b`),
        PathSecurityError
    );

});

test("rechaza rutas vacías o que no son texto", async () => {

    await assert.rejects(resolveSafePath(""), PathSecurityError);
    await assert.rejects(resolveSafePath("   "), PathSecurityError);
    await assert.rejects(resolveSafePath(null), PathSecurityError);
    await assert.rejects(resolveSafePath(42), PathSecurityError);

});

test("acepta una ruta existente dentro de la raíz", async () => {

    const result = await resolveSafePath(
        path.join(root, "inside.txt")
    );

    assert.equal(
        result,
        await fs.promises.realpath(
            path.join(root, "inside.txt")
        )
    );

});

test("resuelve rutas relativas contra la raíz permitida", async () => {

    const result = await resolveSafePath(
        path.join("sub", "nested.txt")
    );

    assert.equal(
        result,
        await fs.promises.realpath(
            path.join(root, "sub", "nested.txt")
        )
    );

});

test("permite un destino nuevo dentro de la raíz", async () => {

    const result = await resolveSafePath(
        path.join(root, "nuevo.txt"),
        { allowMissingLeaf: true }
    );

    assert.equal(
        result,
        path.join(
            await fs.promises.realpath(root),
            "nuevo.txt"
        )
    );

});

test("rechaza una ruta absoluta fuera de la raíz", async () => {

    await assert.rejects(
        resolveSafePath(path.dirname(root)),
        PathSecurityError
    );

});

test("rechaza un destino nuevo fuera de la raíz", async () => {

    await assert.rejects(
        resolveSafePath(
            path.join(path.dirname(root), "evil.txt"),
            { allowMissingLeaf: true }
        ),
        PathSecurityError
    );

});

test("rechaza escapar por un symlink", async (t) => {

    if (process.platform === "win32") {
        t.skip("Crear symlinks requiere privilegios en Windows");
        return;
    }

    const outside = fs.mkdtempSync(
        path.join(os.tmpdir(), "shub-outside-")
    );

    fs.writeFileSync(
        path.join(outside, "secret.txt"),
        "secret"
    );

    const link = path.join(root, "link-outside");

    try {

        fs.symlinkSync(outside, link, "dir");

        await assert.rejects(
            resolveSafePath(
                path.join(link, "secret.txt")
            ),
            PathSecurityError
        );

    } finally {

        fs.rmSync(link, { force: true });
        fs.rmSync(outside, { recursive: true, force: true });

    }

});

test("getDefaultRoot devuelve una ruta absoluta", () => {

    assert.equal(
        path.isAbsolute(getDefaultRoot()),
        true
    );

});
