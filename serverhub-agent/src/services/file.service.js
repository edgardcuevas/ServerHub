const fs = require("fs");
const path = require("path");

const {
    resolveSafePath,
    getDefaultRoot
} = require("../utils/path-safety");

async function listarArchivos(
    currentPath
) {

    const targetPath =
        await resolveSafePath(
            currentPath || getDefaultRoot()
        );

    const entries =
        await fs.promises.readdir(
            targetPath
        );

    const items = [];

    for (const entry of entries) {

        try {

            const fullPath =
                path.join(
                    targetPath,
                    entry
                );

            const stats =
                await fs.promises.stat(
                    fullPath
                );

            items.push({
                name: entry,
                path: fullPath,
                type:
                    stats.isDirectory()
                        ? "directory"
                        : "file",
                size: stats.size
            });

        } catch {

            continue;

        }

    }

    return {
        path: targetPath,
        items
    };

}

async function buscarArchivos(
    rootPath,
    query,
    limit = 100
) {

    if (
        !rootPath ||
        typeof rootPath !== "string"
    ) {
        throw new Error(
            "Ruta de búsqueda requerida"
        );
    }

    if (
        !query ||
        typeof query !== "string" ||
        !query.trim()
    ) {
        throw new Error(
            "Término de búsqueda requerido"
        );
    }

    const parsedLimit =
        Number(limit);

    if (
        !Number.isInteger(
            parsedLimit
        ) ||
        parsedLimit < 1 ||
        parsedLimit > 500
    ) {
        throw new Error(
            "El límite debe ser un entero entre 1 y 500"
        );
    }

    const normalizedRootPath =
        await resolveSafePath(
            rootPath
        );

    const rootStats =
        await fs.promises.stat(
            normalizedRootPath
        );

    if (
        !rootStats.isDirectory()
    ) {
        throw new Error(
            "La ruta de búsqueda no es una carpeta"
        );
    }

    const normalizedQuery =
        query
            .trim()
            .toLowerCase();

    const pendingDirectories = [
        normalizedRootPath
    ];

    const items = [];

    let truncated =
        false;

    while (
        pendingDirectories.length > 0 &&
        items.length < parsedLimit
    ) {

        const currentDirectory =
            pendingDirectories.pop();

        let directory;

        try {

            directory =
                await fs.promises.opendir(
                    currentDirectory
                );

        } catch {

            continue;

        }

        try {

            for await (
                const entry of directory
            ) {

                if (
                    entry.isSymbolicLink()
                ) {
                    continue;
                }

                const fullPath =
                    path.join(
                        currentDirectory,
                        entry.name
                    );

                if (
                    entry.isDirectory()
                ) {
                    pendingDirectories.push(
                        fullPath
                    );
                }

                if (
                    !entry.name
                        .toLowerCase()
                        .includes(
                            normalizedQuery
                        )
                ) {
                    continue;
                }

                let size =
                    0;

                if (
                    entry.isFile()
                ) {

                    try {

                        const stats =
                            await fs.promises.stat(
                                fullPath
                            );

                        size =
                            stats.size;

                    } catch {

                        continue;

                    }

                }

                items.push({
                    name:
                        entry.name,
                    path:
                        fullPath,
                    type:
                        entry.isDirectory()
                            ? "directory"
                            : "file",
                    size
                });

                if (
                    items.length >=
                        parsedLimit
                ) {
                    truncated =
                        pendingDirectories.length > 0;

                    break;
                }

            }

        } catch {

            continue;

        }

    }

    return {
        rootPath:
            normalizedRootPath,
        query:
            query.trim(),
        items,
        count:
            items.length,
        limit:
            parsedLimit,
        truncated
    };

}

async function leerArchivo(
    filePath
) {

    if (
        !filePath ||
        typeof filePath !== "string"
    ) {
        throw new Error(
            "Ruta de archivo requerida"
        );
    }

    const safePath =
        await resolveSafePath(
            filePath
        );

    const stats =
        await fs.promises.stat(
            safePath
        );

    if (
        !stats.isFile()
    ) {
        throw new Error(
            "La ruta indicada no es un archivo"
        );
    }

    const buffer =
    await fs.promises.readFile(
        safePath
    );

return {
        fileName:
            path.basename(
                safePath
            ),
        filePath: safePath,
        size:
            stats.size,
        content:
            buffer.toString(
                "base64"
            )
    };

}

async function escribirArchivo(
    filePath,
    content
) {

    if (
        !filePath ||
        typeof filePath !== "string"
    ) {
        throw new Error(
            "Ruta de archivo requerida"
        );
    }

    if (
    typeof content !== "string"
) {
    throw new Error(
        "Contenido requerido"
    );
}

    const buffer =
        Buffer.from(
            content,
            "base64"
        );

    const safePath =
        await resolveSafePath(
            filePath,
            { allowMissingLeaf: true }
        );

    await fs.promises.writeFile(
        safePath,
        buffer
    );

    const stats =
        await fs.promises.stat(
            safePath
        );

    return {
        success: true,
        filePath: safePath,
        size: stats.size
    };

}

async function crearCarpeta(
    folderPath
) {

    if (
        !folderPath ||
        typeof folderPath !== "string"
    ) {
        throw new Error(
            "Ruta de carpeta requerida"
        );
    }

    const safePath =
        await resolveSafePath(
            folderPath,
            { allowMissingLeaf: true }
        );

    await fs.promises.mkdir(
        safePath,
        {
            recursive: true
        }
    );

    return {
        success: true,
        path: safePath
    };

}

async function renombrar(
    oldPath,
    newPath
) {

    if (
        !oldPath ||
        typeof oldPath !== "string"
    ) {
        throw new Error(
            "Ruta origen requerida"
        );
    }

    if (
        !newPath ||
        typeof newPath !== "string"
    ) {
        throw new Error(
            "Ruta destino requerida"
        );
    }

    const safeOldPath =
        await resolveSafePath(
            oldPath
        );

    const safeNewPath =
        await resolveSafePath(
            newPath,
            { allowMissingLeaf: true }
        );

    await fs.promises.rename(
        safeOldPath,
        safeNewPath
    );

    return {
        success: true,
        oldPath: safeOldPath,
        newPath: safeNewPath
    };

}

async function eliminar(
    targetPath
) {

    if (
        !targetPath ||
        typeof targetPath !== "string"
    ) {
        throw new Error(
            "Ruta requerida"
        );
    }

    const safePath =
        await resolveSafePath(
            targetPath
        );

    const stats =
        await fs.promises.stat(
            safePath
        );

    if (
        stats.isDirectory()
    ) {

        await fs.promises.rm(
            safePath,
            {
                recursive: true,
                force: true
            }
        );

    } else {

        await fs.promises.unlink(
            safePath
        );

    }

    return {
        success: true,
        path: safePath
    };

}

async function mover(
    sourcePath,
    destinationPath
) {

    if (
        !sourcePath ||
        typeof sourcePath !== "string"
    ) {
        throw new Error(
            "Ruta origen requerida"
        );
    }

    if (
        !destinationPath ||
        typeof destinationPath !== "string"
    ) {
        throw new Error(
            "Ruta destino requerida"
        );
    }

    const safeSourcePath =
        await resolveSafePath(
            sourcePath
        );

    const safeDestinationPath =
        await resolveSafePath(
            destinationPath,
            { allowMissingLeaf: true }
        );

    await fs.promises.rename(
        safeSourcePath,
        safeDestinationPath
    );

    return {
        success: true,
        sourcePath: safeSourcePath,
        destinationPath: safeDestinationPath
    };

}

module.exports = {
    listarArchivos,
    buscarArchivos,
    leerArchivo,
    escribirArchivo,
    crearCarpeta,
    renombrar,
    eliminar,
    mover
};
