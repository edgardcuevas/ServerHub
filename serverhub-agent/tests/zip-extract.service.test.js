const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const fs =
    require("fs");
const os =
    require("os");
const path =
    require("path");
const {
    extractZipArchive,
    getZipEntryTarget
} =
    require(
        "../src/services/zip-extract.service"
    );
const {
    buildFromZip,
    prepareZipUpload,
    removeApplicationZipUpload
} =
    require(
        "../src/services/application.service"
    );
const {
    getApplicationZipUploadPaths,
    assertApplicationZipUploadDirectory
} =
    require(
        "../src/utils/application-zip.util"
    );

test(
    "la carpeta de subida ausente se considera inexistente",
    () => {
        const homeDirectory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-zip-home-missing-"
                )
            );

        try {
            assert.equal(
                assertApplicationZipUploadDirectory(
                    322,
                    homeDirectory
                ),
                false
            );
        } finally {
            fs.rmSync(
                homeDirectory,
                {
                    recursive: true,
                    force: true
                }
            );
        }
    }
);

const VALID_ARCHIVE =
    "UEsDBBQAAAAIAA+5fF1RKl5qDgAAAAwAAAAKAAAARG9ja2VyZmlsZXML8vdVSMwpyMxL5QIAUEsDBBQAAAAIAA+5fF3kNs63FAAAABIAAAAMAAAAc3JjL2luZGV4LmpzS87PK87PSdXLyU/XUMrPVtLkAgBQSwECFAAUAAAACAAPuXxdUSpeag4AAAAMAAAACgAAAAAAAAAAAAAAgAEAAAAARG9ja2VyZmlsZVBLAQIUABQAAAAIAA+5fF3kNs63FAAAABIAAAAMAAAAAAAAAAAAAACAATYAAABzcmMvaW5kZXguanNQSwUGAAAAAAIAAgByAAAAdAAAAAAA";
const TRAVERSAL_ARCHIVE =
    "UEsDBBQAAAAIAA+5fF1RKl5qDgAAAAwAAAAKAAAARG9ja2VyZmlsZXML8vdVSMwpyMxL5QIAUEsDBBQAAAAIAA+5fF37OSuCBQAAAAMAAAANAAAALi4vZXNjYXBlLnR4dEtKTAEAUEsBAhQAFAAAAAgAD7l8XVEqXmoOAAAADAAAAAoAAAAAAAAAAAAAAIABAAAAAERvY2tlcmZpbGVQSwECFAAUAAAACAAPuXxd+zkrggUAAAADAAAADQAAAAAAAAAAAAAAgAE2AAAALi4vZXNjYXBlLnR4dFBLBQYAAAAAAgACAHMAAABmAAAAAAA=";
const SYMLINK_ARCHIVE =
    "UEsDBBQAAAAAAAAAIQC7CabWDQAAAA0AAAAEAAAAbGluay4uL2VzY2FwZS50eHRQSwECFAMUAAAAAAAAACEAuwmm1g0AAAANAAAABAAAAAAAAAAAAAAA/6EAAAAAbGlua1BLBQYAAAAAAQABADIAAAAvAAAAAAA=";

function writeArchive(filePath, data) {
    fs.writeFileSync(
        filePath,
        Buffer.from(data, "base64")
    );
}

test(
    "rechaza rutas ZIP absolutas, con traversal o separadores alternativos",
    () => {
        const destination =
            path.join(
                os.tmpdir(),
                "serverhub-zip-test"
            );

        for (const fileName of [
            "../escape.txt",
            "/etc/passwd",
            "C:/escape.txt",
            "folder\\escape.txt"
        ]) {
            assert.throws(
                () =>
                    getZipEntryTarget(
                        fileName,
                        destination
                    ),
                /ruta de archivo no permitida/
            );
        }
    }
);

test(
    "extrae archivos válidos y rechaza traversal y enlaces simbólicos",
    async () => {
        const root =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-zip-extract-"
                )
            );

        try {
            const archivePath =
                path.join(root, "source.zip");
            const destination =
                path.join(root, "extracted");

            writeArchive(
                archivePath,
                VALID_ARCHIVE
            );
            const result =
                await extractZipArchive(
                    archivePath,
                    destination
                );

            assert.equal(
                result.entryCount,
                2
            );
            assert.equal(
                fs.readFileSync(
                    path.join(
                        destination,
                        "Dockerfile"
                    ),
                    "utf8"
                ),
                "FROM alpine\n"
            );
            assert.equal(
                fs.readFileSync(
                    path.join(
                        destination,
                        "src",
                        "index.js"
                    ),
                    "utf8"
                ),
                'console.log("ok")\n'
            );

            writeArchive(
                archivePath,
                TRAVERSAL_ARCHIVE
            );
            await assert.rejects(
                extractZipArchive(
                    archivePath,
                    path.join(root, "bad-traversal")
                ),
                /invalid relative path|ruta de archivo no permitida/
            );
            assert.equal(
                fs.existsSync(
                    path.join(root, "escape.txt")
                ),
                false
            );

            writeArchive(
                archivePath,
                SYMLINK_ARCHIVE
            );
            await assert.rejects(
                extractZipArchive(
                    archivePath,
                    path.join(root, "bad-symlink")
                ),
                /enlaces simbólicos/
            );
        } finally {
            fs.rmSync(
                root,
                {
                    recursive: true,
                    force: true
                }
            );
        }
    }
);

test(
    "rechaza una carpeta de subida que escape del home mediante un enlace simbólico",
    {
        skip:
            process.platform === "win32"
                ? "Crear symlinks requiere privilegios en Windows"
                : false
    },
    async () => {
        const homeDirectory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-zip-home-link-"
                )
            );
        const outsideDirectory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-zip-outside-"
                )
            );

        try {
            fs.symlinkSync(
                outsideDirectory,
                path.join(
                    homeDirectory,
                    ".serverhub"
                ),
                "dir"
            );

            await assert.rejects(
                prepareZipUpload(
                    { applicationId: 322 },
                    { homeDirectory }
                ),
                /ruta no permitida/
            );

            assert.equal(
                fs.existsSync(
                    path.join(
                        outsideDirectory,
                        "app-uploads"
                    )
                ),
                false
            );

            assert.throws(
                () =>
                    removeApplicationZipUpload(
                        322,
                        homeDirectory
                    ),
                /ruta no permitida/
            );
            assert.equal(
                fs.existsSync(outsideDirectory),
                true
            );
        } finally {
            fs.rmSync(
                homeDirectory,
                {
                    recursive: true,
                    force: true
                }
            );
            fs.rmSync(
                outsideDirectory,
                {
                    recursive: true,
                    force: true
                }
            );
        }
    }
);

test(
    "prepara una ubicación privada y construye una imagen desde el ZIP",
    async () => {
        const homeDirectory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-zip-home-"
                )
            );

        try {
            const prepared =
                await prepareZipUpload(
                    { applicationId: 321 },
                    { homeDirectory }
                );
            const paths =
                getApplicationZipUploadPaths(
                    321,
                    homeDirectory
                );

            assert.equal(
                prepared.uploadPath,
                paths.archive
            );
            if (process.platform !== "win32") {
                assert.equal(
                    fs.statSync(
                        paths.directory
                    ).mode & 0o777,
                    0o700
                );
            }

            writeArchive(
                paths.archive,
                VALID_ARCHIVE
            );
            let builtFrom;
            const result =
                await buildFromZip(
                    {
                        applicationId: 321,
                        source: paths.archive
                    },
                    () => {},
                    {
                        homeDirectory,
                        buildImage:
                            async (
                                image,
                                dockerfile,
                                repository
                            ) => {
                                assert.match(
                                    image,
                                    /^serverhub-app-321:build-/
                                );
                                assert.equal(
                                    fs.existsSync(
                                        dockerfile
                                    ),
                                    true
                                );
                                builtFrom =
                                    repository;
                            },
                        startImage:
                            async image => ({
                                image
                            })
                    }
                );

            assert.match(
                result.image,
                /^serverhub-app-321:build-/
            );
            assert.equal(
                fs.existsSync(builtFrom),
                false
            );
            await assert.rejects(
                buildFromZip(
                    {
                        applicationId: 321,
                        source:
                            path.join(
                                homeDirectory,
                                "outside.zip"
                            )
                    },
                    () => {},
                    { homeDirectory }
                ),
                /ruta del ZIP/
            );
        } finally {
            fs.rmSync(
                homeDirectory,
                {
                    recursive: true,
                    force: true
                }
            );
        }
    }
);
