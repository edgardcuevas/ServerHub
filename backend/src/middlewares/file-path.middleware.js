const PATH_FIELDS = [
    "path",
    "rootPath",
    "oldPath",
    "newPath",
    "sourcePath",
    "destinationPath",
    "filePath"
];

function hasTraversal(value) {

    if (value.includes("\0")) {
        return true;
    }

    return value
        .split(/[\\/]+/)
        .includes("..");

}

/**
 * Rechaza rutas con `..` o NUL antes de encolarlas al agente.
 * El agente sigue siendo quien aplica el confinamiento real,
 * porque solo él conoce sus raíces permitidas.
 */
function validateFilePathInput(
    req,
    res,
    next
) {

    const body = req.body || {};

    for (const field of PATH_FIELDS) {

        if (
            !(field in body) ||
            body[field] === undefined ||
            body[field] === null
        ) {
            continue;
        }

        const value = body[field];

        if (
            typeof value !== "string" ||
            hasTraversal(value)
        ) {

            return res.status(400).json({
                success: false,
                code: "INVALID_PATH",
                message: "Ruta no válida"
            });

        }

    }

    return next();

}

module.exports = {
    validateFilePathInput
};
