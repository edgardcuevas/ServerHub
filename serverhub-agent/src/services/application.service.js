const fs =
    require("fs");
const path =
    require("path");
const os =
    require("os");
const {
    ejecutarConProgreso
} = require(
    "../utils/exec.util"
);
const {
    isValidGitRepositoryUrl,
    isValidPrivateGitRepositoryUrl,
    isValidGitBranch,
    isValidApplicationHealthcheck,
    isValidApplicationCompose
} = require(
    "../utils/application-source.util"
);
const {
    getApplicationZipUploadPaths,
    ensureApplicationZipUploadDirectory,
    assertApplicationZipUploadDirectory,
    assertApplicationZipUploadPath
} = require(
    "../utils/application-zip.util"
);
const {
    extractZipArchive,
    MAX_ZIP_ARCHIVE_BYTES
} = require(
    "./zip-extract.service"
);
const caddy =
    require(
        "./caddy.service"
    );

const APP_DEPLOY_KEY_DIR =
    path.join(
        os.homedir(),
        ".serverhub",
        "app-keys"
    );

function getDeployKeyPaths(
    applicationId,
    keyDirectory = APP_DEPLOY_KEY_DIR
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

    const stem =
        path.join(
            keyDirectory,
            `app-${applicationId}`
        );

    return {
        directory:
            keyDirectory,
        privateKey:
            stem,
        publicKey:
            `${stem}.pub`,
        knownHosts:
            path.join(
                keyDirectory,
                "known_hosts"
            )
    };
}

function quoteShellPath(value) {
    return `'${String(value).replace(
        /'/g,
        "'\\''"
    )}'`;
}

async function generateDeployKey(
    payload,
    dependencies = {}
) {
    const execute =
        dependencies.execute ||
        ejecutarConProgreso;
    const paths =
        getDeployKeyPaths(
            payload.applicationId,
            dependencies.keyDirectory
        );

    fs.mkdirSync(
        paths.directory,
        {
            recursive: true,
            mode: 0o700
        }
    );
    fs.chmodSync(
        paths.directory,
        0o700
    );

    const hasPrivate =
        fs.existsSync(paths.privateKey);
    const hasPublic =
        fs.existsSync(paths.publicKey);

    if (
        hasPublic &&
        !hasPrivate
    ) {
        throw new Error(
            "Existe la clave pública pero falta la privada; no se sobrescribió ninguna clave"
        );
    }

    if (!hasPrivate) {
        try {
            await execute({
                comando: "ssh-keygen",
                args: [
                    "-q",
                    "-t",
                    "ed25519",
                    "-N",
                    "",
                    "-C",
                    `ServerHub application ${payload.applicationId}`,
                    "-f",
                    paths.privateKey
                ],
                timeoutMs:
                    30 * 1000
            });
        } catch (error) {
            if (error.code === "ENOENT") {
                throw new Error(
                    "OpenSSH no está instalado en el servidor (falta ssh-keygen)"
                );
            }
            throw error;
        }
    } else if (!hasPublic) {
        let result;
        try {
            result =
                await execute({
                    comando: "ssh-keygen",
                    args: [
                        "-y",
                        "-f",
                        paths.privateKey
                    ],
                    timeoutMs:
                        30 * 1000
                });
        } catch (error) {
            if (error.code === "ENOENT") {
                throw new Error(
                    "OpenSSH no está instalado en el servidor (falta ssh-keygen)"
                );
            }
            throw error;
        }
        fs.writeFileSync(
            paths.publicKey,
            `${result.stdout.trim()}\n`,
            {
                mode: 0o644,
                flag: "wx"
            }
        );
    }

    fs.chmodSync(
        paths.privateKey,
        0o600
    );
    fs.chmodSync(
        paths.publicKey,
        0o644
    );

    const publicKey =
        fs.readFileSync(
            paths.publicKey,
            "utf8"
        ).trim();

    if (
        !/^ssh-ed25519 [A-Za-z0-9+/]+={0,3}(?: .*)?$/.test(
            publicKey
        )
    ) {
        throw new Error(
            "ssh-keygen no produjo una clave pública Ed25519 válida"
        );
    }

    return {
        publicKey
    };
}

function removeDeployKey(
    applicationId
) {
    const paths =
        getDeployKeyPaths(
            applicationId
        );

    fs.rmSync(
        paths.privateKey,
        { force: true }
    );
    fs.rmSync(
        paths.publicKey,
        { force: true }
    );
}

const DOCKER_TIMEOUT_MS =
    20 * 60 * 1000;

/*
 * `docker build` compila dentro del servidor: un `npm ci` + `npm run build`
 * en un servidor modesto puede pasar de 20 minutos. El limite se sube a una
 * hora y se puede ajustar por entorno sin publicar otra version.
 */
const DOCKER_BUILD_TIMEOUT_MS =
    (Number(
        process.env.SERVERHUB_DOCKER_BUILD_TIMEOUT_MS
    ) ||
        60 * 60 * 1000);

async function docker(
    args,
    reportEvent,
    {
        timeoutMs = DOCKER_TIMEOUT_MS
    } = {}
) {
    return ejecutarConProgreso({
        comando: "docker",
        args,
        timeoutMs,
        onLine:
            (stream, line) =>
                reportEvent?.(
                    stream,
                    line
                )
    });
}

function normalizeHealthcheck(value) {
    if (!isValidApplicationHealthcheck(value)) {
        throw new Error(
            "El healthcheck debe ser texto de hasta 500 caracteres sin saltos de línea ni caracteres nulos"
        );
    }

    return typeof value === "string" &&
        value.trim()
        ? value.trim()
        : null;
}

function dockerExists(name) {
    return ejecutarConProgreso({
        comando: "docker",
        args:
            ["container", "inspect", name],
        timeoutMs:
            30 * 1000
    }).then(
        () => true,
        () => false
    );
}

async function waitForContainer(
    name,
    reportEvent,
    dependencies = {}
) {
    const inspectContainer =
        dependencies.inspectContainer ||
        (async (containerName) =>
            docker(
                [
                    "inspect",
                    "-f",
                    "{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}",
                    containerName
                ],
                reportEvent
            ));
    const delay =
        dependencies.delay ||
        (milliseconds =>
            new Promise(
                resolve =>
                    setTimeout(
                        resolve,
                        milliseconds
                    )
            ));

    for (
        let attempt = 0;
        attempt < 90;
        attempt += 1
    ) {
        const result =
            await inspectContainer(name).catch(
                () => null
            );
        const [
            containerStatus,
            healthStatus
        ] =
            result?.stdout
                ?.trim()
                .split("|") || [];

        if (
            containerStatus === "running" &&
            (
                healthStatus === "none" ||
                healthStatus === "healthy"
            )
        ) {
            return;
        }

        if (
            healthStatus === "unhealthy"
        ) {
            throw new Error(
                "El contenedor quedó en estado unhealthy"
            );
        }

        if (
            ["exited", "dead"].includes(
                containerStatus
            )
        ) {
            throw new Error(
                `El contenedor terminó antes de estar listo (${containerStatus})`
            );
        }

        await delay(1000);
    }

    throw new Error(
        "El contenedor no alcanzó el estado saludable en 90 segundos"
    );
}

async function deployImage(
    payload,
    reportEvent,
    image = payload.source,
    pull = true,
    dependencies = {}
) {
    const name =
        payload.containerName;
    const temporary =
        `${name}-next`;
    const healthcheck =
        normalizeHealthcheck(
            payload.healthcheck
        );
    const runDocker =
        dependencies.docker ||
        (args =>
            docker(
                args,
                reportEvent
            ));
    const hasContainer =
        dependencies.dockerExists ||
        dockerExists;
    const wait =
        dependencies.waitForContainer ||
        ((containerName) =>
            waitForContainer(
                containerName,
                reportEvent,
                dependencies.waitOptions
            ));

    if (pull) {
        reportEvent?.(
            "stdout",
            `Descargando ${image}`
        );
        await runDocker(
            ["pull", image]
        );
    }

    if (
        await hasContainer(temporary)
    ) {
        await runDocker(
            ["rm", "-f", temporary]
        );
    }

    const args =
        [
            "run",
            "-d",
            "--name",
            temporary,
            "--restart",
            payload.restartPolicy ||
                "unless-stopped",
            "--network",
            "serverhub-edge"
        ];

    if (
        payload.cpuLimit
    ) {
        args.push(
            "--cpus",
            payload.cpuLimit
        );
    }

    if (
        payload.memoryLimit
    ) {
        args.push(
            "--memory",
            payload.memoryLimit
        );
    }

    if (healthcheck) {
        args.push(
            "--health-cmd",
            healthcheck,
            "--health-interval=5s",
            "--health-timeout=3s",
            "--health-retries=3",
            "--health-start-period=10s"
        );
    }

    for (
        const [key, value]
        of Object.entries(
            payload.env || {}
        )
    ) {
        args.push(
            "-e",
            `${key}=${value}`
        );
    }

    for (
        const volume
        of payload.volumes || []
    ) {
        let mount =
            volume.containerPath;

        if (
            volume.volumeName
        ) {
            mount =
                `${volume.volumeName}:${mount}`;
        } else if (
            volume.hostPath
        ) {
            mount =
                `${volume.hostPath}:${mount}`;
        } else {
            continue;
        }

        if (
            volume.readOnly
        ) {
            mount += ":ro";
        }

        args.push(
            "-v",
            mount
        );
    }

    args.push(image);

    try {
        await runDocker(args);
        for (
            const networkName
            of payload.databaseNetworks || []
        ) {
            if (
                typeof networkName !== "string" ||
                !/^serverhub-db-\d+$/.test(networkName)
            ) {
                throw new Error(
                    "La red de base de datos no es válida"
                );
            }
            await runDocker([
                "network",
                "connect",
                networkName,
                temporary
            ]);
        }
        await wait(temporary);
    } catch (error) {
        try {
            if (
                await hasContainer(temporary)
            ) {
                await runDocker(
                    ["rm", "-f", temporary]
                );
            }
        } catch (cleanupError) {
            error.message =
                `${error.message}; no se pudo eliminar el contenedor temporal: ${cleanupError.message}`;
        }
        throw error;
    }

    const hadCurrent =
        await hasContainer(name);
    const previous =
        `${name}-previous`;

    if (
        await hasContainer(previous)
    ) {
        await runDocker(
            ["rm", "-f", previous]
        );
    }

    if (hadCurrent) {
        await runDocker(
            ["rename", name, previous]
        );
    }

    await runDocker(
        ["rename", temporary, name]
    );

    const applyRoute =
        dependencies.applyRoute ||
        caddy.applyRoute;
    let route = null;

    if (
        payload.domain &&
        payload.internalPort
    ) {
        try {
            route = await applyRoute(
                {
                    applicationId:
                        payload.applicationId,
                    domain:
                        payload.domain,
                    containerName: name,
                    internalPort:
                        payload.internalPort,
                    previousContainerName:
                        hadCurrent
                            ? previous
                            : null
                },
                dependencies.caddyDependencies ||
                    dependencies
            );
        } catch (error) {
            try {
                await runDocker(
                    ["rename", name, temporary]
                );
            } catch (revertError) {
                // Ignorar.
            }

            if (hadCurrent) {
                try {
                    await runDocker(
                        ["rename", previous, name]
                    );
                } catch (revertError) {
                    // Ignorar.
                }
            }

            try {
                await runDocker(
                    ["rm", "-f", temporary]
                );
            } catch (cleanupError) {
                // Ignorar.
            }

            throw error;
        }
    }

    return {
        log:
            `Imagen desplegada: ${image}`,
        image,
        containerName: name,
        previousContainerName:
            hadCurrent
                ? previous
                : null,
        route
    };
}

function generateNodeDockerfile(repository, payload) {
    const packagePath =
        path.join(repository, "package.json");

    if (!fs.existsSync(packagePath)) {
        return null;
    }

    let packageJson;
    try {
        packageJson =
            JSON.parse(
                fs.readFileSync(packagePath, "utf8")
            );
    } catch {
        return null;
    }

    const dependencies = {
        ...(packageJson.dependencies || {}),
        ...(packageJson.devDependencies || {})
    };
    const scripts =
        packageJson.scripts || {};
    const isVite =
        Boolean(dependencies.vite) ||
        Boolean(scripts["build"]);
    const port =
        isVite
            ? 3000
            : Number(payload.internalPort) || 3000;

    if (!payload.internalPort) {
        payload.internalPort = port;
    }

    if (isVite) {
        return [
            "FROM node:20-alpine",
            "WORKDIR /app",
            "COPY package*.json ./",
            "RUN npm ci",
            "COPY . .",
            "RUN npm run build",
            "EXPOSE 3000",
            "CMD [\"npm\", \"run\", \"preview\", \"--\", \"--host\", \"0.0.0.0\", \"--port\", \"3000\"]",
            ""
        ].join("\n");
    }

    return [
        "FROM node:20-alpine",
        "WORKDIR /app",
        "COPY package*.json ./",
        "RUN npm ci --omit=dev",
        "COPY . .",
        `ENV PORT=${port}`,
        `EXPOSE ${port}`,
        `CMD ${JSON.stringify(["npm", "start"])}`,
        ""
    ].join("\n");
}

async function buildFromGit(
    payload,
    reportEvent,
    dependencies = {}
) {
    const isPrivate =
        payload.sourceType ===
        "GIT_PRIVATE";

    if (
        isPrivate
            ? !isValidPrivateGitRepositoryUrl(
                payload.source
            )
            : !isValidGitRepositoryUrl(
                payload.source
            )
    ) {
        throw new Error(
            isPrivate
                ? "El repositorio privado debe usar git@github.com:propietario/repositorio.git"
                : "El repositorio debe ser una URL HTTPS pública de GitHub sin credenciales"
        );
    }

    if (
        !isValidGitBranch(payload.branch)
    ) {
        throw new Error(
            "La rama Git no es válida"
        );
    }

    const workdir =
        fs.mkdtempSync(
            path.join(
                os.tmpdir(),
                "serverhub-build-"
            )
        );
    const repository =
        path.join(
            workdir,
            "source"
        );
    const image =
        `serverhub-app-${payload.applicationId}:build-${Date.now()}`;

    try {
        const cloneArgs = [
            "-c",
            "credential.helper=",
            "-c",
            "protocol.file.allow=never",
            "clone",
            "--depth",
            "1",
            "--no-tags"
        ];

        if (payload.branch) {
            cloneArgs.push(
                "--branch",
                payload.branch
            );
        }

        cloneArgs.push(
            "--",
            payload.source,
            repository
        );

        const execute =
            dependencies.execute ||
            ejecutarConProgreso;
        const paths =
            isPrivate
                ? getDeployKeyPaths(
                    payload.applicationId,
                    dependencies.keyDirectory
                )
                : null;

        if (
            isPrivate &&
            !fs.existsSync(
                paths.privateKey
            )
        ) {
            throw new Error(
                "Primero genera la deploy key de esta aplicación y añádela al repositorio de GitHub"
            );
        }

        const gitEnv = isPrivate
            ? {
                GIT_ALLOW_PROTOCOL: "ssh",
                GIT_CONFIG_NOSYSTEM: "1",
                GIT_CONFIG_GLOBAL: os.devNull,
                GIT_TERMINAL_PROMPT: "0",
                GIT_SSH_COMMAND:
                    `ssh -F ${quoteShellPath(os.devNull)} -i ${quoteShellPath(paths.privateKey)} -o IdentitiesOnly=yes -o BatchMode=yes -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=${quoteShellPath(paths.knownHosts)} -o GlobalKnownHostsFile=${quoteShellPath(os.devNull)}`
            }
            : {
                GIT_ALLOW_PROTOCOL: "https",
                GIT_CONFIG_NOSYSTEM: "1",
                GIT_TERMINAL_PROMPT: "0"
            };

        await execute({
            comando: "git",
            args: cloneArgs,
            env: gitEnv,
            timeoutMs:
                10 * 60 * 1000,
            onLine:
                (stream, line) =>
                    reportEvent?.(
                        stream,
                        line
                    )
        });

        const dockerfile =
            path.join(
                repository,
                "Dockerfile"
            );

        if (
            !fs.existsSync(dockerfile) ||
            !fs.statSync(dockerfile).isFile()
        ) {
            const generated =
                generateNodeDockerfile(
                    repository,
                    payload
                );
            if (!generated) {
                throw new Error(
                    "El repositorio no contiene un Dockerfile en su raíz ni una plantilla Node compatible"
                );
            }
            fs.writeFileSync(
                dockerfile,
                generated,
                "utf8"
            );
            reportEvent?.(
                "stdout",
                "No había Dockerfile; se generó una plantilla Node compatible"
            );
        }

        const buildImage =
            dependencies.buildImage ||
            (async () => {
                reportEvent?.(
                    "stdout",
                    `Construyendo imagen ${image}`
                );
                await docker(
                    [
                        "build",
                        "--tag",
                        image,
                        "--file",
                        dockerfile,
                        repository
                    ],
                    reportEvent,
                    {
                        timeoutMs:
                            DOCKER_BUILD_TIMEOUT_MS
                    }
                );
            });

        await buildImage(
            image,
            dockerfile,
            repository
        );

        const startImage =
            dependencies.startImage ||
            (() =>
                deployImage(
                    payload,
                    reportEvent,
                    image,
                    false
                ));

        return startImage(image);
    } finally {
        fs.rmSync(
            workdir,
            {
                recursive: true,
                force: true
            }
        );
    }
}

async function prepareZipUpload(
    payload,
    dependencies = {}
) {
    const paths =
        ensureApplicationZipUploadDirectory(
            payload.applicationId,
            dependencies.homeDirectory
        );

    assertApplicationZipUploadPath(
        paths.archive,
        dependencies.homeDirectory
    );

    return {
        uploadPath: paths.archive,
        maxUploadBytes:
            MAX_ZIP_ARCHIVE_BYTES
    };
}

function removeApplicationZipUpload(
    applicationId,
    homeDirectory = os.homedir()
) {
    const paths =
        getApplicationZipUploadPaths(
            applicationId,
            homeDirectory
        );

    if (
        !assertApplicationZipUploadDirectory(
            applicationId,
            homeDirectory
        )
    ) {
        return;
    }

    fs.rmSync(
        paths.directory,
        {
            recursive: true,
            force: true
        }
    );
}

async function buildFromZip(
    payload,
    reportEvent,
    dependencies = {}
) {
    const paths =
        getApplicationZipUploadPaths(
            payload.applicationId,
            dependencies.homeDirectory
        );
    const archiveApplicationId =
        assertApplicationZipUploadPath(
            payload.source,
            dependencies.homeDirectory
        );

    if (
        typeof payload.source !== "string" ||
        archiveApplicationId !==
            payload.applicationId ||
        path.resolve(payload.source) !==
            path.resolve(paths.archive)
    ) {
        throw new Error(
            "La ruta del ZIP de la aplicación no es válida"
        );
    }

    const workdir =
        fs.mkdtempSync(
            path.join(
                os.tmpdir(),
                "serverhub-zip-build-"
            )
        );
    const repository =
        path.join(
            workdir,
            "source"
        );
    const image =
        `serverhub-app-${payload.applicationId}:build-${Date.now()}`;

    try {
        await extractZipArchive(
            paths.archive,
            repository
        );

        const dockerfile =
            path.join(
                repository,
                "Dockerfile"
            );

        if (
            !fs.existsSync(dockerfile) ||
            !fs.statSync(dockerfile).isFile()
        ) {
            const generated =
                generateNodeDockerfile(
                    repository,
                    payload
                );
            if (!generated) {
                throw new Error(
                    "El ZIP no contiene un Dockerfile en su raíz ni una plantilla Node compatible"
                );
            }
            fs.writeFileSync(
                dockerfile,
                generated,
                "utf8"
            );
            reportEvent?.(
                "stdout",
                "No había Dockerfile; se generó una plantilla Node compatible"
            );
        }

        const buildImage =
            dependencies.buildImage ||
            (async () => {
                reportEvent?.(
                    "stdout",
                    `Construyendo imagen ${image}`
                );
                await docker(
                    [
                        "build",
                        "--tag",
                        image,
                        "--file",
                        dockerfile,
                        repository
                    ],
                    reportEvent,
                    {
                        timeoutMs:
                            DOCKER_BUILD_TIMEOUT_MS
                    }
                );
            });

        await buildImage(
            image,
            dockerfile,
            repository
        );

        const startImage =
            dependencies.startImage ||
            (() =>
                deployImage(
                    payload,
                    reportEvent,
                    image,
                    false
                ));

        return startImage(image);
    } finally {
        fs.rmSync(
            workdir,
            {
                recursive: true,
                force: true
            }
        );
    }
}

async function deployCompose(
    payload,
    reportEvent
) {
    if (
        !isValidApplicationCompose(
            payload.source
        )
    ) {
        throw new Error(
            "Docker Compose no es válido"
        );
    }

    const workdir =
        fs.mkdtempSync(
            path.join(
                os.tmpdir(),
                "serverhub-compose-"
            )
        );

    try {
        const composeFile =
            path.join(
                workdir,
                "docker-compose.yml"
            );
        // El despliegue normal usa la fuente actual. El rollback de
        // Compose se ejecuta en runContainerCommand (APP_ROLLBACK) y
        // no pasa por aqui.
        const composeSource =
            payload.source;
        if (
            !isValidApplicationCompose(
                composeSource
            )
        ) {
            throw new Error(
                "Docker Compose no es válido"
            );
        }
        fs.writeFileSync(
            composeFile,
            composeSource,
            "utf8"
        );
        const project =
            `serverhub-app-${payload.applicationId}`;
        const composeArgs =
            [
                "compose",
                "-f",
                composeFile,
                "-p",
                project
            ];

        await docker(
            [
                ...composeArgs,
                "up",
                "-d",
                "--remove-orphans"
            ],
            reportEvent
        );

        const servicesResult =
            await docker(
                [
                    ...composeArgs,
                    "config",
                    "--services"
                ],
                reportEvent
            );
        const service =
            String(
                servicesResult.stdout ||
                    ""
            )
                .trim()
                .split(/\s+/)
                .find(Boolean);

        if (!service) {
            throw new Error(
                "El Compose no declara ningún servicio"
            );
        }

        const psResult =
            await docker(
                [
                    ...composeArgs,
                    "ps",
                    "-q",
                    service
                ],
                reportEvent
            );
        const containerId =
            String(
                psResult.stdout ||
                    ""
            )
                .trim()
                .split(/\s+/)[0];

        if (!containerId) {
            throw new Error(
                "Docker Compose no inició el servicio"
            );
        }

        if (
            payload.containerName &&
            payload.containerName !== containerId
        ) {
            if (
                await dockerExists(
                    payload.containerName
                )
            ) {
                await docker(
                    [
                        "rm",
                        "-f",
                        payload.containerName
                    ],
                    reportEvent
                );
            }
            await docker(
                [
                    "rename",
                    containerId,
                    payload.containerName
                ],
                reportEvent
            );
        }

        await waitForContainer(
            payload.containerName ||
                containerId,
            reportEvent
        );

        let route = null;
        if (
            payload.domain &&
            payload.internalPort
        ) {
            route =
                await caddy.applyRoute(
                    {
                        applicationId:
                            payload.applicationId,
                        domain:
                            payload.domain,
                        containerName:
                            payload.containerName ||
                                containerId,
                        internalPort:
                            payload.internalPort,
                        previousContainerName:
                            null
                    },
                    { reportEvent }
                );
        }

        return {
            log:
                `Compose desplegado con el servicio ${service}`,
            image:
                null,
            containerName:
                payload.containerName ||
                containerId,
            previousContainerName:
                null,
            route
        };
    } finally {
        fs.rmSync(
            workdir,
            {
                recursive: true,
                force: true
            }
        );
    }
}

async function deployApplication(
    payload,
    reportEvent
) {
    normalizeHealthcheck(
        payload.healthcheck
    );

    if (payload.sourceType === "GIT") {
        return buildFromGit(
            payload,
            reportEvent
        );
    }

    if (
        payload.sourceType ===
            "GIT_PRIVATE"
    ) {
        return buildFromGit(
            payload,
            reportEvent
        );
    }

    if (
        payload.sourceType === "ZIP"
    ) {
        return buildFromZip(
            payload,
            reportEvent
        );
    }

    if (
        payload.sourceType === "COMPOSE"
    ) {
        return deployCompose(
            payload,
            reportEvent
        );
    }

    if (payload.sourceType !== "IMAGE") {
        throw new Error(
            "Esta fuente no está habilitada todavía"
        );
    }

    return deployImage(
        payload,
        reportEvent
    );
}

async function runContainerCommand(
    payload,
    commandType,
    reportEvent,
    dependencies = {}
) {
    const name =
        payload.containerName;
    const applyRoute =
        dependencies.applyRoute ||
        caddy.applyRoute;
    const removeRoute =
        dependencies.removeRoute ||
        caddy.removeRoute;
    const caddyDependencies =
        dependencies.caddyDependencies ||
        dependencies;

    if (
        payload.sourceType === "COMPOSE"
    ) {
        if (
            !isValidApplicationCompose(
                payload.source
            )
        ) {
            throw new Error(
                "Docker Compose no es válido"
            );
        }

        const workdir =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-compose-command-"
                )
            );

        try {
            const composeFile =
                path.join(
                    workdir,
                    "docker-compose.yml"
                );
            const composeSource =
                commandType === "APP_ROLLBACK"
                    ? payload.previousSource
                    : payload.source;
            if (
                commandType === "APP_ROLLBACK" &&
                !isValidApplicationCompose(
                    composeSource
                )
            ) {
                throw new Error(
                    "No existe una configuración Compose anterior disponible"
                );
            }
            fs.writeFileSync(
                composeFile,
                composeSource,
                "utf8"
            );
            const composeArgs =
                [
                    "compose",
                    "-f",
                    composeFile,
                    "-p",
                    `serverhub-app-${payload.applicationId}`
                ];
            const action =
                {
                    APP_LOGS:
                        ["logs", "--tail", "500"],
                    APP_START:
                        ["start"],
                    APP_STOP:
                        ["stop"],
                    APP_RESTART:
                        ["restart"],
                    APP_REMOVE:
                        ["down", "--remove-orphans"]
                }[
                    commandType
                ];

            if (!action) {
                if (
                    commandType !==
                        "APP_ROLLBACK"
                ) {
                    throw new Error(
                        "Acción Compose no válida"
                    );
                }
            }

            if (
                commandType ===
                    "APP_REMOVE" &&
                payload.domain
            ) {
                await removeRoute(
                    payload.applicationId,
                    caddyDependencies
                );
            }

            let composeAction =
                action;
            if (
                commandType ===
                    "APP_ROLLBACK"
            ) {
                composeAction =
                    [
                        "up",
                        "-d",
                        "--remove-orphans"
                    ];
            }

            const result =
                await docker(
                    [
                        ...composeArgs,
                        ...composeAction
                    ],
                    reportEvent
                );

            let route = null;
            if (
                commandType ===
                    "APP_ROLLBACK"
            ) {
                const servicesResult =
                    await docker(
                        [
                            ...composeArgs,
                            "config",
                            "--services"
                        ],
                        reportEvent
                    );
                const service =
                    String(
                        servicesResult.stdout ||
                            ""
                    ).trim().split(/\s+/)[0];
                const psResult =
                    await docker(
                        [
                            ...composeArgs,
                            "ps",
                            "-q",
                            service
                        ],
                        reportEvent
                    );
                const containerId =
                    String(
                        psResult.stdout ||
                            ""
                    ).trim().split(/\s+/)[0];
                if (
                    containerId &&
                    payload.containerName &&
                    containerId !== payload.containerName &&
                    !(await dockerExists(
                        payload.containerName
                    ))
                ) {
                    await docker(
                        [
                            "rename",
                            containerId,
                            payload.containerName
                        ],
                        reportEvent
                    );
                }
                await waitForContainer(
                    payload.containerName ||
                        containerId,
                    reportEvent
                );
            }

            if (
                commandType ===
                    "APP_ROLLBACK" &&
                payload.domain &&
                payload.internalPort
            ) {
                route =
                    await applyRoute(
                        {
                            applicationId:
                                payload.applicationId,
                            domain:
                                payload.domain,
                            containerName:
                                payload.containerName,
                            internalPort:
                                payload.internalPort,
                            previousContainerName:
                                null
                        },
                        caddyDependencies
                    );
            }

            if (
                commandType ===
                    "APP_REMOVE"
            ) {
                removeDeployKey(
                    payload.applicationId
                );
                removeApplicationZipUpload(
                    payload.applicationId
                );
            }

            return {
                log:
                    commandType === "APP_LOGS"
                        ? result.stdout
                        : commandType === "APP_ROLLBACK"
                            ? "Rollback de Docker Compose aplicado"
                            : `Docker Compose ${commandType} ejecutado`,
                route,
                previousSource:
                    commandType ===
                        "APP_ROLLBACK"
                        ? composeSource
                        : null
            };
        } finally {
            fs.rmSync(
                workdir,
                {
                    recursive: true,
                    force: true
                }
            );
        }
    }

    if (
        commandType ===
            "APP_LOGS"
    ) {
        const result =
            await docker(
                [
                    "logs",
                    "--tail",
                    "500",
                    name
                ],
                reportEvent
            );
        return {
            log:
                result.stdout
        };
    }

    const dockerAction =
        {
            APP_START:
                "start",
            APP_STOP:
                "stop",
            APP_RESTART:
                "restart",
            APP_REMOVE:
                "rm",
            APP_ROLLBACK:
                "restart"
        }[
            commandType
        ];

    if (
        commandType ===
            "APP_REMOVE"
    ) {
        if (payload.domain) {
            try {
                await removeRoute(
                    payload.applicationId,
                    caddyDependencies
                );
            } catch (error) {
                throw new Error(
                    `No se pudo limpiar la ruta de Caddy: ${error.message}`
                );
            }
        }

        await docker(
            ["rm", "-f", name],
            reportEvent
        );
        if (
            payload.previousContainerName &&
            await dockerExists(
                payload.previousContainerName
            )
        ) {
            await docker(
                [
                    "rm",
                    "-f",
                    payload.previousContainerName
                ],
                reportEvent
            );
        }
        removeDeployKey(
            payload.applicationId
        );
        removeApplicationZipUpload(
            payload.applicationId
        );
        return {
            log:
                `Contenedor ${name} eliminado`
        };
    }

    if (
        commandType ===
            "APP_ROLLBACK"
    ) {
        const previous =
            payload.previousContainerName;

        if (
            !previous ||
            !(await dockerExists(previous))
        ) {
            throw new Error(
                "No existe un despliegue anterior disponible"
            );
        }

        if (payload.domain) {
            try {
                await applyRoute(
                    {
                        applicationId:
                            payload.applicationId,
                        domain:
                            payload.domain,
                        containerName:
                            previous,
                        internalPort:
                            payload.internalPort,
                        previousContainerName:
                            null
                    },
                    caddyDependencies
                );
            } catch (error) {
                throw new Error(
                    `No se pudo restaurar la ruta de Caddy: ${error.message}`
                );
            }
        }

        if (
            await dockerExists(name)
        ) {
            await docker(
                ["rm", "-f", name],
                reportEvent
            );
        }

        await docker(
            ["rename", previous, name],
            reportEvent
        );
        await docker(
            ["start", name],
            reportEvent
        );

        return {
            log:
                "Rollback aplicado"
        };
    }

    await docker(
        [dockerAction, name],
        reportEvent
    );

    if (
        ["APP_START", "APP_RESTART"].includes(
            commandType
        ) &&
        payload.domain
    ) {
        try {
            await applyRoute(
                {
                    applicationId:
                        payload.applicationId,
                    domain:
                        payload.domain,
                    containerName: name,
                    internalPort:
                        payload.internalPort,
                    previousContainerName:
                        payload
                            .previousContainerName
                },
                caddyDependencies
            );
        } catch (error) {
            throw new Error(
                `No se pudo actualizar la ruta de Caddy: ${error.message}`
            );
        }
    }

    return {
        log:
            `${dockerAction} aplicado a ${name}`
    };
}

module.exports = {
    deployApplication,
    deployCompose,
    deployImage,
    runContainerCommand,
    buildFromGit,
    buildFromZip,
    prepareZipUpload,
    removeApplicationZipUpload,
    generateDeployKey,
    getDeployKeyPaths,
    waitForContainer,
    DOCKER_BUILD_TIMEOUT_MS
};
