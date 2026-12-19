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
    deployApplication,
    deployImage,
    runContainerCommand,
    buildFromGit,
    generateDeployKey,
    waitForContainer,
    DOCKER_BUILD_TIMEOUT_MS
} =
    require(
        "../src/services/application.service"
    );
const {
    isValidGitBranch,
    isValidGitRepositoryUrl,
    isValidPrivateGitRepositoryUrl,
    isValidApplicationHealthcheck,
    isValidApplicationCompose
} =
    require(
        "../src/utils/application-source.util"
    );

    test(
        "rechaza Compose sin la sección services",
        () => {
            assert.equal(
                isValidApplicationCompose(
                    "version: '3'\nweb:\n  image: nginx"
                ),
                false
            );
            assert.equal(
                isValidApplicationCompose(
                    "services:\n  web:\n    image: nginx"
                ),
                true
            );
        }
    );

    test(
        "rollback Compose exige una configuración anterior",
        async () => {
            await assert.rejects(
                runContainerCommand(
                    {
                        applicationId: 77,
                        sourceType: "COMPOSE",
                        source:
                            "services:\n  web:\n    image: nginx",
                        previousSource: null,
                        containerName:
                            "serverhub-demo"
                    },
                    "APP_ROLLBACK",
                    () => {}
                ),
                /configuración Compose anterior/
            );
        }
    );

    test(
        "valida repositorios privados por SSH de GitHub",
        () => {
            assert.equal(
                isValidPrivateGitRepositoryUrl(
                    "git@github.com:acme/demo.git"
                ),
                true
            );
            assert.equal(
                isValidPrivateGitRepositoryUrl(
                    "git@github.com:acme/demo.git;id"
                ),
                false
            );
        }
    );

    test(
        "valida el comando opcional de healthcheck",
        () => {
            assert.equal(
                isValidApplicationHealthcheck(
                    "curl -fsS http://localhost/health"
                ),
                true
            );
            assert.equal(
                isValidApplicationHealthcheck(
                    "curl /health\nanother-command"
                ),
                false
            );
            assert.equal(
                isValidApplicationHealthcheck(
                    " ".repeat(501)
                ),
                false
            );
        }
    );

    test(
        "rechaza healthchecks inválidos antes de clonar o desplegar",
        async () => {
            await assert.rejects(
                deployApplication(
                    {
                        applicationId: 31,
                        sourceType: "GIT",
                        source:
                            "https://github.com/acme/demo.git",
                        healthcheck:
                            "curl /health\nanother-command"
                    },
                    () => {}
                ),
                /healthcheck/
            );
        }
    );

    test(
        "waitForContainer exige estado saludable cuando Docker define un healthcheck",
        async () => {
            const statuses = [
                "running|starting",
                "running|healthy"
            ];
            const delays = [];

            await waitForContainer(
                "demo-next",
                () => {},
                {
                    inspectContainer: async () => ({
                        stdout: statuses.shift()
                    }),
                    delay: async milliseconds => {
                        delays.push(milliseconds);
                    }
                }
            );

            assert.deepEqual(delays, [1000]);
        }
    );

    test(
        "waitForContainer falla rápido ante healthcheck unhealthy o contenedor detenido",
        async () => {
            for (
                const [status, message] of [
                    ["running|unhealthy", /unhealthy/],
                    ["exited|none", /terminó antes de estar listo/]
                ]
            ) {
                await assert.rejects(
                    waitForContainer(
                        "demo-next",
                        () => {},
                        {
                            inspectContainer: async () => ({
                                stdout: status
                            }),
                            delay: async () => {
                                assert.fail(
                                    "No debe esperar un estado terminal"
                                );
                            }
                        }
                    ),
                    message
                );
            }
        }
    );

    test(
        "deployImage aplica healthcheck y no promueve si el contenedor nuevo falla",
        async () => {
            const commands = [];
            let temporaryChecks = 0;

            await assert.rejects(
                deployImage(
                    {
                        applicationId: 7,
                        containerName: "demo",
                        source: "demo:latest",
                        healthcheck:
                            "curl -fsS http://localhost/health"
                    },
                    () => {},
                    undefined,
                    false,
                    {
                        docker: async args => {
                            commands.push(args);
                        },
                        dockerExists: async name => {
                            if (name === "demo-next") {
                                temporaryChecks += 1;
                                return temporaryChecks > 1;
                            }
                            return name === "demo";
                        },
                        waitForContainer: async () => {
                            throw new Error(
                                "El contenedor quedó en estado unhealthy"
                            );
                        }
                    }
                ),
                /unhealthy/
            );

            const runArgs =
                commands.find(
                    args => args[0] === "run"
                );
            assert.ok(runArgs);
            assert.ok(
                runArgs.includes(
                    "--health-cmd"
                )
            );
            assert.ok(
                runArgs.includes(
                    "curl -fsS http://localhost/health"
                )
            );
            assert.ok(
                commands.some(
                    args =>
                        args[0] === "rm" &&
                        args.includes("demo-next")
                )
            );
            assert.equal(
                commands.some(
                    args => args[0] === "rename"
                ),
                false
            );
        }
    );

    test(
        "deployImage promueve el contenedor nuevo solo después de que esté saludable",
        async () => {
            const operations = [];

            const result =
                await deployImage(
                    {
                        applicationId: 8,
                        containerName: "healthy-app",
                        source: "healthy-app:latest",
                        healthcheck:
                            "curl -fsS http://localhost/health"
                    },
                    () => {},
                    undefined,
                    false,
                    {
                        docker: async args => {
                            operations.push(
                                `docker:${args.join(" ")}`
                            );
                        },
                        dockerExists: async name =>
                            name === "healthy-app",
                        waitForContainer: async name => {
                            assert.equal(
                                name,
                                "healthy-app-next"
                            );
                            operations.push("healthy");
                        }
                    }
                );

            assert.equal(
                result.containerName,
                "healthy-app"
            );
            assert.ok(
                operations.indexOf("healthy") <
                    operations.indexOf(
                        "docker:rename healthy-app healthy-app-previous"
                    )
            );
            assert.ok(
                operations.indexOf("healthy") <
                    operations.indexOf(
                        "docker:rename healthy-app-next healthy-app"
                    )
            );
        }
    );

    test(
        "genera una deploy key idempotente y solo devuelve la clave pública",
        async () => {
            const keyDirectory =
                fs.mkdtempSync(
                    path.join(
                        os.tmpdir(),
                        "serverhub-key-test-"
                    )
                );
            let calls = 0;

            try {
                const execute =
                    async (options) => {
                        calls += 1;
                        assert.equal(
                            options.comando,
                            "ssh-keygen"
                        );
                        assert.equal(
                            options.args.includes(
                                "-N"
                            ),
                            true
                        );
                        const privateKey =
                            options.args.at(-1);
                        fs.writeFileSync(
                            privateKey,
                            "private test material"
                        );
                        fs.writeFileSync(
                            `${privateKey}.pub`,
                            "ssh-ed25519 AAAATEST serverhub\n"
                        );
                        return {
                            stdout: ""
                        };
                    };

                const first =
                    await generateDeployKey(
                        { applicationId: 12 },
                        { execute, keyDirectory }
                    );
                const second =
                    await generateDeployKey(
                        { applicationId: 12 },
                        { execute, keyDirectory }
                    );

                assert.deepEqual(
                    first,
                    {
                        publicKey:
                            "ssh-ed25519 AAAATEST serverhub"
                    }
                );
                assert.deepEqual(
                    second,
                    first
                );
                assert.equal(calls, 1);
                if (process.platform !== "win32") {
                    assert.equal(
                        fs.statSync(
                            path.join(
                                keyDirectory,
                                "app-12"
                            )
                        ).mode & 0o777,
                        0o600
                    );
                    assert.equal(
                        fs.statSync(keyDirectory).mode & 0o777,
                        0o700
                    );
                }
                assert.equal(
                    JSON.stringify(first).includes(
                        "private test material"
                    ),
                    false
                );
            } finally {
                fs.rmSync(
                    keyDirectory,
                    {
                        recursive: true,
                        force: true
                    }
                );
            }
        }
    );

    test(
        "no clona repositorios privados sin una clave local",
        async () => {
            const keyDirectory =
                fs.mkdtempSync(
                    path.join(
                        os.tmpdir(),
                        "serverhub-key-missing-"
                    )
                );

            try {
                await assert.rejects(
                    buildFromGit(
                        {
                            applicationId: 15,
                            sourceType: "GIT_PRIVATE",
                            source:
                                "git@github.com:acme/private.git"
                        },
                        () => {},
                        {
                            keyDirectory,
                            execute: async () => {
                                assert.fail(
                                    "No debe invocar git sin clave"
                                );
                            }
                        }
                    ),
                    /Primero genera la deploy key/
                );
            } finally {
                fs.rmSync(
                    keyDirectory,
                    {
                        recursive: true,
                        force: true
                    }
                );
            }
        }
    );

test(
    "solo acepta repositorios Git por HTTPS público",
    async () => {
        assert.equal(
            isValidGitRepositoryUrl(
                "https://github.com/acme/demo.git"
            ),
            true
        );
        assert.equal(
            isValidGitBranch(
                "feature/phase-4"
            ),
            true
        );
        assert.equal(
            isValidGitRepositoryUrl(
                "file:///etc/passwd"
            ),
            false
        );

        await assert.rejects(
            deployApplication(
                {
                    sourceType:
                        "GIT",
                    source:
                        "http://localhost/repo.git",
                    applicationId: 1
                },
                () => {}
            ),
            /HTTPS pública de GitHub/
        );
    }
);

test(
    "un build lento tiene mas de 20 minutos de margen",
    () => {
        /*
         * Un `npm ci && npm run build` dentro de un servidor modesto
         * se pasaba del limite fijo de 20 min y el despliegue fallaba
         * con "Tiempo de espera agotado ejecutando docker".
         */
        assert.ok(
            DOCKER_BUILD_TIMEOUT_MS >=
                60 * 60 * 1000,
            `esperado >= 60 min, recibido ${DOCKER_BUILD_TIMEOUT_MS}`
        );
    }
);

test(
    "buildFromGit usa argumentos separados, exige Dockerfile y limpia el checkout",
    async () => {
        let cloneCommand;
        let buildArguments;
        let launchImage;

        const result =
            await buildFromGit(
                {
                    applicationId: 42,
                    sourceType: "GIT",
                    source:
                        "https://github.com/acme/demo.git",
                    branch:
                        "release/1"
                },
                () => {},
                {
                    execute: async (options) => {
                        cloneCommand = options;
                        const repository =
                            options.args.at(-1);
                        fs.mkdirSync(
                            repository,
                            {
                                recursive: true
                            }
                        );
                        fs.writeFileSync(
                            `${repository}/Dockerfile`,
                            "FROM alpine"
                        );
                        return {
                            stdout: ""
                        };
                    },
                    buildImage: async (...args) => {
                        buildArguments = args;
                    },
                    startImage: async (image) => {
                        launchImage = image;
                        return {
                            image
                        };
                    }
                }
            );

        assert.equal(
            cloneCommand.comando,
            "git"
        );
        assert.equal(
            cloneCommand.env.GIT_ALLOW_PROTOCOL,
            "https"
        );
        assert.equal(
            cloneCommand.args.includes(
                "release/1"
            ),
            true
        );
        assert.equal(
            cloneCommand.args.includes(
                "https://github.com/acme/demo.git"
            ),
            true
        );
        assert.equal(
            cloneCommand.args.includes(
                "&&"
            ),
            false
        );
        assert.equal(
            buildArguments[1].endsWith(
                "Dockerfile"
            ),
            true
        );
        assert.equal(
            launchImage,
            result.image
        );
        assert.equal(
            fs.existsSync(
                require("path").dirname(
                    buildArguments[2]
                )
            ),
            false
        );
    }
);

test(
    "buildFromGit rechaza repositorios sin Dockerfile y elimina el checkout",
    async () => {
        let repositoryPath;
        let buildCalled = false;

        await assert.rejects(
            buildFromGit(
                {
                    applicationId: 43,
                    sourceType: "GIT",
                    source:
                        "https://github.com/acme/no-dockerfile.git"
                },
                () => {},
                {
                    execute: async (options) => {
                        repositoryPath =
                            options.args.at(-1);
                        fs.mkdirSync(
                            repositoryPath,
                            {
                                recursive: true
                            }
                        );

                        return {
                            stdout: ""
                        };
                    },
                    buildImage: async () => {
                        buildCalled = true;
                    }
                }
            ),
            /Dockerfile en su raíz/
        );

        assert.equal(buildCalled, false);
        assert.equal(
            fs.existsSync(
                require("path").dirname(
                    repositoryPath
                )
            ),
            false
        );
    }
);

test(
    "buildFromGit clona repositorios privados solo por SSH usando la clave local",
    async () => {
        const keyDirectory =
            fs.mkdtempSync(
                path.join(
                    os.tmpdir(),
                    "serverhub-private-clone-"
                )
            );
        const privateKey =
            path.join(
                keyDirectory,
                "app-16"
            );
        let cloneCommand;

        fs.writeFileSync(
            privateKey,
            "private key test material"
        );

        try {
            await buildFromGit(
                {
                    applicationId: 16,
                    sourceType: "GIT_PRIVATE",
                    source:
                        "git@github.com:acme/private.git",
                    branch: "main"
                },
                () => {},
                {
                    keyDirectory,
                    execute: async (options) => {
                        cloneCommand = options;
                        const repository =
                            options.args.at(-1);
                        fs.mkdirSync(
                            repository,
                            {
                                recursive: true
                            }
                        );
                        fs.writeFileSync(
                            path.join(
                                repository,
                                "Dockerfile"
                            ),
                            "FROM alpine"
                        );
                        return {
                            stdout: ""
                        };
                    },
                    buildImage: async () => {},
                    startImage: async (image) => ({
                        image
                    })
                }
            );

            assert.equal(
                cloneCommand.env.GIT_ALLOW_PROTOCOL,
                "ssh"
            );
            assert.equal(
                cloneCommand.env.GIT_SSH_COMMAND.includes(
                    privateKey
                ),
                true
            );
            assert.equal(
                cloneCommand.env.GIT_SSH_COMMAND.includes(
                    "StrictHostKeyChecking=accept-new"
                ),
                true
            );
            assert.equal(
                cloneCommand.args.includes(
                    "git@github.com:acme/private.git"
                ),
                true
            );
            assert.equal(
                cloneCommand.args.includes("main"),
                true
            );
        } finally {
            fs.rmSync(
                keyDirectory,
                {
                    recursive: true,
                    force: true
                }
            );
        }
    }
);
