const fs = require("fs");
const path = require("path");

const ROOTS_ENV = "SERVERHUB_FILE_ROOTS";

class PathSecurityError extends Error {

    constructor(message = "Ruta no permitida") {

        super(message);
        this.name = "PathSecurityError";
        this.code = "INVALID_PATH";

    }

}

let cachedDefaultRoots = null;

function defaultRoots() {

    if (cachedDefaultRoots) {
        return cachedDefaultRoots;
    }

    if (process.platform !== "win32") {
        cachedDefaultRoots = ["/"];
        return cachedDefaultRoots;
    }

    const roots = [];

    for (let code = 65; code <= 90; code += 1) {

        const root = `${String.fromCharCode(code)}:\\`;

        try {

            if (fs.existsSync(root)) {
                roots.push(root);
            }

        } catch {
            // Una unidad inaccesible no debe impedir el resto.
        }

    }

    cachedDefaultRoots =
        roots.length > 0
            ? roots
            : [path.parse(process.cwd()).root];

    return cachedDefaultRoots;

}

function configuredRoots() {

    const raw = process.env[ROOTS_ENV];

    if (typeof raw === "string" && raw.trim() !== "") {

        const parts = raw
            .split(path.delimiter)
            .map((item) => item.trim())
            .filter(Boolean);

        if (parts.length > 0) {
            return parts;
        }

    }

    return defaultRoots();

}

function normalizeRoots() {

    const seen = new Set();
    const roots = [];

    for (const root of configuredRoots()) {

        const absolute = path.resolve(root);
        const key =
            process.platform === "win32"
                ? absolute.toLowerCase()
                : absolute;

        if (seen.has(key)) {
            continue;
        }

        seen.add(key);
        roots.push(absolute);

    }

    return roots;

}

function assertNoTraversal(rawPath) {

    if (rawPath.includes("\0")) {
        throw new PathSecurityError("Ruta no válida");
    }

    // Se separan ambos estilos para que un payload de Windows no pase en Linux.
    const segments = rawPath.split(/[\\/]+/);

    if (segments.includes("..")) {
        throw new PathSecurityError("Ruta no permitida");
    }

}

async function realpathOrResolve(target) {

    try {

        return await fs.promises.realpath(target);

    } catch (error) {

        if (error.code !== "ENOENT") {
            throw error;
        }

        return path.resolve(target);

    }

}

async function resolveExistingAncestor(target) {

    let current = path.resolve(target);
    const remainder = [];

    while (true) {

        try {

            return {
                real: await fs.promises.realpath(current),
                remainder
            };

        } catch (error) {

            if (error.code !== "ENOENT") {
                throw error;
            }

            const parent = path.dirname(current);

            if (parent === current) {

                return {
                    real: current,
                    remainder
                };

            }

            remainder.unshift(path.basename(current));
            current = parent;

        }

    }

}

function isInside(root, candidate) {

    const relative = path.relative(root, candidate);

    if (relative === "") {
        return true;
    }

    return (
        !relative.startsWith("..") &&
        !path.isAbsolute(relative)
    );

}

/**
 * Devuelve una ruta absoluta y canónica o lanza PathSecurityError.
 * La resolución de symlinks evita que un enlace dentro de la raíz
 * apunte a fuera: comprobar solo el texto no lo detectaría.
 */
async function resolveSafePath(
    inputPath,
    { allowMissingLeaf = false } = {}
) {

    if (
        typeof inputPath !== "string" ||
        inputPath.trim() === ""
    ) {
        throw new PathSecurityError("Ruta requerida");
    }

    assertNoTraversal(inputPath);

    const roots = normalizeRoots();
    const primaryRoot = roots[0];

    const absolute = path.isAbsolute(inputPath)
        ? path.resolve(inputPath)
        : path.resolve(primaryRoot, inputPath);

    let candidate;

    if (allowMissingLeaf) {

        const { real, remainder } =
            await resolveExistingAncestor(absolute);

        candidate =
            remainder.length > 0
                ? path.join(real, ...remainder)
                : real;

    } else {

        candidate = await fs.promises.realpath(absolute);

    }

    for (const root of roots) {

        const realRoot = await realpathOrResolve(root);

        if (isInside(realRoot, candidate)) {
            return candidate;
        }

    }

    throw new PathSecurityError(
        "Ruta fuera del directorio permitido"
    );

}

function getDefaultRoot() {

    return normalizeRoots()[0];

}

module.exports = {
    PathSecurityError,
    resolveSafePath,
    getDefaultRoot
};
