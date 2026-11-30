const fs =
    require("fs");
const os =
    require("os");
const path =
    require("path");

function getApplicationZipUploadPaths(
    applicationId,
    homeDirectory = os.homedir()
) {
    if (
        typeof applicationId !== "number" ||
        !Number.isSafeInteger(applicationId) ||
        applicationId < 1
    ) {
        throw new Error(
            "Identificador de aplicación no válido"
        );
    }

    const directory =
        path.join(
            homeDirectory,
            ".serverhub",
            "app-uploads",
            `app-${applicationId}`
        );

    return {
        directory,
        archive:
            path.join(
                directory,
                "source.zip"
            )
    };
}

function ensureApplicationZipUploadDirectory(
    applicationId,
    homeDirectory = os.homedir()
) {
    const paths =
        getApplicationZipUploadPaths(
            applicationId,
            homeDirectory
        );
    const realHome =
        fs.realpathSync(homeDirectory);
    const components = [
        ".serverhub",
        "app-uploads",
        `app-${applicationId}`
    ];
    let current =
        realHome;

    for (const component of components) {
        current =
            path.join(
                current,
                component
            );

        if (fs.existsSync(current)) {
            const stats =
                fs.lstatSync(current);

            if (
                stats.isSymbolicLink() ||
                !stats.isDirectory()
            ) {
                throw new Error(
                    "La ubicación de subida ZIP contiene una ruta no permitida"
                );
            }
        } else {
            fs.mkdirSync(
                current,
                {
                    mode: 0o700
                }
            );
        }

        if (
            path.resolve(
                fs.realpathSync(current)
            ) !==
            path.resolve(current)
        ) {
            throw new Error(
                "La ubicación de subida ZIP no puede salir del directorio del agente"
            );
        }

        fs.chmodSync(
            current,
            0o700
        );
    }

    return paths;
}

function assertApplicationZipUploadDirectory(
    applicationId,
    homeDirectory = os.homedir()
) {
    const paths =
        getApplicationZipUploadPaths(
            applicationId,
            homeDirectory
        );

    if (!fs.existsSync(paths.directory)) {
        return false;
    }

    const realHome =
        fs.realpathSync(homeDirectory);
    let current =
        realHome;

    for (const component of [
        ".serverhub",
        "app-uploads",
        `app-${applicationId}`
    ]) {
        current =
            path.join(
                current,
                component
            );
        const stats =
            fs.lstatSync(current);

        if (
            stats.isSymbolicLink() ||
            !stats.isDirectory() ||
            path.resolve(
                fs.realpathSync(current)
            ) !== path.resolve(current)
        ) {
            throw new Error(
                "La ubicación de subida ZIP contiene una ruta no permitida"
            );
        }
    }

    return true;
}

function getApplicationIdFromZipUploadPath(
    filePath,
    homeDirectory = os.homedir()
) {
    if (
        typeof filePath !== "string"
    ) {
        return null;
    }

    const root =
        path.join(
            homeDirectory,
            ".serverhub",
            "app-uploads"
        );
    const relative =
        path.relative(
            root,
            path.resolve(filePath)
        );
    const match =
        /^app-([1-9][0-9]*)[\\/]source\.zip$/.exec(
            relative
        );

    if (!match) {
        return null;
    }

    const applicationId =
        Number(match[1]);

    return Number.isSafeInteger(applicationId)
        ? applicationId
        : null;
}

function assertApplicationZipUploadPath(
    filePath,
    homeDirectory = os.homedir()
) {
    const applicationId =
        getApplicationIdFromZipUploadPath(
            filePath,
            homeDirectory
        );

    if (applicationId === null) {
        return null;
    }

    if (
        !assertApplicationZipUploadDirectory(
            applicationId,
            homeDirectory
        )
    ) {
        throw new Error(
            "El directorio de subida ZIP no existe"
        );
    }

    const paths =
        getApplicationZipUploadPaths(
            applicationId,
            homeDirectory
        );

    try {
        const stats =
            fs.lstatSync(paths.archive);

        if (
            stats.isSymbolicLink() ||
            !stats.isFile()
        ) {
            throw new Error(
                "El archivo ZIP no puede ser un enlace simbólico ni un directorio"
            );
        }
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
    }

    return applicationId;
}

module.exports = {
    getApplicationZipUploadPaths,
    getApplicationIdFromZipUploadPath,
    ensureApplicationZipUploadDirectory,
    assertApplicationZipUploadDirectory,
    assertApplicationZipUploadPath
};
