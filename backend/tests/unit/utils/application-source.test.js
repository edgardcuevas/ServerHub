const test =
    require("node:test");
const assert =
    require("node:assert/strict");

const {
    SOURCE_TYPES,
    isValidGitBranch,
    isValidGitRepositoryUrl,
    isValidPrivateGitRepositoryUrl,
    isValidApplicationZipPath,
    isValidApplicationHealthcheck,
    isValidApplicationCompose,
    getFailedApplicationDeploymentStatus
} = require(
    "../../../src/utils/application-source.util"
);

test(
    "habilita imágenes y repositorios Git públicos y privados",
    () => {
        assert.deepEqual(
            [...SOURCE_TYPES],
            ["IMAGE", "GIT", "GIT_PRIVATE", "ZIP", "COMPOSE"]
        );
    }
);

test(
    "valida únicamente Compose con servicios y tamaño acotado",
    () => {
        assert.equal(
            isValidApplicationCompose(
                "services:\n  web:\n    image: nginx:alpine"
            ),
            true
        );
        assert.equal(
            isValidApplicationCompose(
                "version: '3'\nweb:\n  image: nginx"
            ),
            false
        );
        assert.equal(
            isValidApplicationCompose(
                "services:\n  web:\n    image: nginx\0"
            ),
            false
        );
    }
);

test(
    "acepta únicamente la ruta ZIP privada asociada a la aplicación",
    () => {
        assert.equal(
            isValidApplicationZipPath(
                "/home/agent/.serverhub/app-uploads/app-42/source.zip",
                42
            ),
            true
        );
        assert.equal(
            isValidApplicationZipPath(
                "/home/agent/.serverhub/app-uploads/app-43/source.zip",
                42
            ),
            false
        );
        assert.equal(
            isValidApplicationZipPath(
                "/home/agent/.serverhub/app-uploads/app-42/other.zip",
                42
            ),
            false
        );
    }
);

test(
    "acepta URLs HTTPS públicas sin credenciales",
    () => {
        assert.equal(
            isValidGitRepositoryUrl(
                "https://github.com/acme/demo.git"
            ),
            true
        );
    }
);

test(
    "acepta únicamente la URL SSH de un repositorio privado de GitHub",
    () => {
        assert.equal(
            isValidPrivateGitRepositoryUrl(
                "git@github.com:acme/demo.git"
            ),
            true
        );
        assert.equal(
            isValidPrivateGitRepositoryUrl(
                "git@github.com:acme/demo"
            ),
            true
        );

        for (
            const value of [
                "https://github.com/acme/demo.git",
                "git@github.com:acme/demo.git;touch",
                "git@github.com:acme/demo/other.git",
                "git@gitlab.com:acme/demo.git",
                "ssh://git@github.com/acme/demo.git",
                "git@github.com:acme/demo.git?ref=main"
            ]
        ) {
            assert.equal(
                isValidPrivateGitRepositoryUrl(value),
                false,
                value
            );
        }
    }
);

test(
    "rechaza esquemas, hosts locales y credenciales Git",
    () => {
        const invalidUrls = [
            "http://github.com/acme/demo.git",
            "file:///tmp/demo",
            "https://localhost/demo.git",
            "https://git.local/demo.git",
            "https://gitlab.com/acme/demo.git",
            "https://example.com/acme/demo.git",
            "https://127.0.0.1/demo.git",
            "https://user:token@github.com/acme/demo.git",
            "https://github.com/acme/demo.git#branch",
            "https://github.com:444/acme/demo.git",
            "https://github.com/acme/demo.git?ref=main",
            "https://github.com/acme/demo/tree/main"
        ];

        for (const value of invalidUrls) {
            assert.equal(
                isValidGitRepositoryUrl(value),
                false,
                value
            );
        }
    }
);

test(
    "valida referencias Git y rechaza opciones o secuencias inseguras",
    () => {
        assert.equal(
            isValidGitBranch("feature/phase-4"),
            true
        );
        assert.equal(
            isValidGitBranch(undefined),
            true
        );

        for (
            const branch of [
                "--upload-pack=bad",
                "feature/../main",
                "feature//main",
                "main.lock",
                "main "
            ]
        ) {
            assert.equal(
                isValidGitBranch(branch),
                false,
                branch
            );
        }
    }
);

test(
    "valida el comando opcional de healthcheck",
    () => {
        assert.equal(
            isValidApplicationHealthcheck(null),
            true
        );
        assert.equal(
            isValidApplicationHealthcheck(
                "curl -fsS http://localhost/health"
            ),
            true
        );
        assert.equal(
            isValidApplicationHealthcheck(" ".repeat(501)),
            false
        );
        assert.equal(
            isValidApplicationHealthcheck(
                "curl /health\nanother-command"
            ),
            false
        );
        assert.equal(
            isValidApplicationHealthcheck(
                `curl\0/health`
            ),
            false
        );
    }
);

test(
    "un redespliegue fallido conserva el estado del despliegue existente",
    () => {
        assert.equal(
            getFailedApplicationDeploymentStatus(
                "RUNNING"
            ),
            "RUNNING"
        );
        assert.equal(
            getFailedApplicationDeploymentStatus(
                "STOPPED"
            ),
            "STOPPED"
        );
        assert.equal(
            getFailedApplicationDeploymentStatus(
                "CREATED"
            ),
            "FAILED"
        );
    }
);
