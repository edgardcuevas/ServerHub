const fs =
    require("fs");
const path =
    require("path");
const yauzl =
    require("yauzl");
const {
    Transform
} =
    require("stream");
const {
    pipeline
} =
    require("stream/promises");

const MAX_ZIP_ARCHIVE_BYTES =
    100 * 1024 * 1024;
const MAX_ZIP_EXTRACTED_BYTES =
    500 * 1024 * 1024;
const MAX_ZIP_ENTRIES =
    10000;

function getZipEntryTarget(
    fileName,
    destination
) {
    if (
        typeof fileName !== "string" ||
        fileName.length === 0 ||
        fileName.length > 1024 ||
        /[\0-\x1f]/.test(fileName) ||
        fileName.includes("\\") ||
        fileName.includes(":") ||
        fileName.startsWith("/")
    ) {
        throw new Error(
            "El ZIP contiene una ruta de archivo no permitida"
        );
    }

    const isDirectory =
        fileName.endsWith("/");
    const segments =
        fileName.split("/");

    if (isDirectory) {
        segments.pop();
    }

    if (
        segments.length === 0 ||
        segments.some(
            segment =>
                segment === "" ||
                segment === "." ||
                segment === ".."
        )
    ) {
        throw new Error(
            "El ZIP contiene una ruta de archivo no permitida"
        );
    }

    const target =
        path.resolve(
            destination,
            ...segments
        );
    const relative =
        path.relative(
            destination,
            target
        );

    if (
        relative === ".." ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error(
            "El ZIP intenta escribir fuera de su directorio"
        );
    }

    return {
        target,
        isDirectory
    };
}

async function extractZipArchive(
    archivePath,
    destination
) {
    const archiveStats =
        fs.statSync(archivePath);

    if (
        !archiveStats.isFile() ||
        archiveStats.size === 0 ||
        archiveStats.size >
            MAX_ZIP_ARCHIVE_BYTES
    ) {
        throw new Error(
            "El ZIP debe ser un archivo de hasta 100 MiB"
        );
    }

    fs.mkdirSync(
        destination,
        {
            recursive: true,
            mode: 0o700
        }
    );

    const zipFile =
        await yauzl.openPromise(
            archivePath,
            {
                lazyEntries: true,
                decodeStrings: true,
                validateEntrySizes: true,
                strictFileNames: true
            }
        );

    let totalExtractedBytes = 0;
    let entryCount = 0;
    const seenPaths =
        new Set();

    try {
        if (
            zipFile.entryCount >
            MAX_ZIP_ENTRIES
        ) {
            throw new Error(
                "El ZIP supera el límite de 10000 archivos"
            );
        }

        for await (
            const entry of
            zipFile.eachEntry()
        ) {
            entryCount += 1;
            if (
                entryCount >
                MAX_ZIP_ENTRIES
            ) {
                throw new Error(
                    "El ZIP supera el límite de 10000 archivos"
                );
            }

            if (
                entry.generalPurposeBitFlag & 1
            ) {
                throw new Error(
                    "No se admiten ZIP cifrados"
                );
            }

            const {
                target,
                isDirectory
            } =
                getZipEntryTarget(
                    entry.fileName,
                    destination
                );
            const relative =
                path.relative(
                    destination,
                    target
                );
            const duplicateKey =
                relative.toLowerCase();

            if (seenPaths.has(duplicateKey)) {
                throw new Error(
                    "El ZIP contiene rutas duplicadas"
                );
            }
            seenPaths.add(duplicateKey);

            const fileMode =
                (
                    entry.externalFileAttributes >>>
                    16
                ) & 0xffff;
            const fileType =
                fileMode & 0xf000;

            if (
                fileType === 0xa000
            ) {
                throw new Error(
                    "No se permiten enlaces simbólicos en el ZIP"
                );
            }

            if (
                fileType !== 0 &&
                fileType !== 0x4000 &&
                fileType !== 0x8000
            ) {
                throw new Error(
                    "El ZIP contiene un tipo de archivo no permitido"
                );
            }

            if (
                !Number.isSafeInteger(
                    entry.uncompressedSize
                ) ||
                entry.uncompressedSize < 0
            ) {
                throw new Error(
                    "El ZIP contiene un tamaño de archivo no válido"
                );
            }

            totalExtractedBytes +=
                entry.uncompressedSize;

            if (
                totalExtractedBytes >
                MAX_ZIP_EXTRACTED_BYTES
            ) {
                throw new Error(
                    "El ZIP supera el límite de extracción de 500 MiB"
                );
            }

            if (
                isDirectory ||
                fileType === 0x4000
            ) {
                if (
                    entry.uncompressedSize !== 0
                ) {
                    throw new Error(
                        "El ZIP contiene un directorio con datos"
                    );
                }
                fs.mkdirSync(
                    target,
                    {
                        recursive: true,
                        mode: 0o755
                    }
                );
                continue;
            }

            fs.mkdirSync(
                path.dirname(target),
                {
                    recursive: true,
                    mode: 0o755
                }
            );

            const mode =
                fileMode & 0o111
                    ? 0o755
                    : 0o644;
            let entryBytes = 0;
            const limiter =
                new Transform({
                    transform(
                        chunk,
                        encoding,
                        callback
                    ) {
                        entryBytes +=
                            chunk.length;

                        if (
                            entryBytes >
                                entry.uncompressedSize ||
                            totalExtractedBytes -
                                entry.uncompressedSize +
                                entryBytes >
                                MAX_ZIP_EXTRACTED_BYTES
                        ) {
                            callback(
                                new Error(
                                    "El ZIP excede el tamaño declarado o el límite de extracción"
                                )
                            );
                            return;
                        }

                        callback(
                            null,
                            chunk
                        );
                    }
                });
            const input =
                await zipFile.openReadStreamPromise(
                    entry
                );
            const output =
                fs.createWriteStream(
                    target,
                    {
                        flags: "wx",
                        mode
                    }
                );

            await pipeline(
                input,
                limiter,
                output
            );
        }
    } finally {
        zipFile.close();
    }

    return {
        entryCount,
        extractedBytes:
            totalExtractedBytes
    };
}

module.exports = {
    extractZipArchive,
    getZipEntryTarget,
    MAX_ZIP_ARCHIVE_BYTES,
    MAX_ZIP_EXTRACTED_BYTES,
    MAX_ZIP_ENTRIES
};
