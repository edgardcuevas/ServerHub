const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const path =
    require("node:path");

const {
    spawnSync
} = require("node:child_process");

const ENV_MODULE =
    path.resolve(
        __dirname,
        "..",
        "..",
        "..",
        "src",
        "config",
        "env.js"
    );

const JWT_SECRET_TEST =
    "jwt-secret-sintetico-de-prueba";

const PEPPER_ADMIN_TEST =
    "9f86d081884c7d659a2feaa0c55ad015" +
    "a3bf4f1b2b0b822cd15d6c15b0f00a08";

const PEPPER_REFRESH_TEST =
    "a".repeat(64);

function loadEnv(overrides = {}) {

    const env = {
        ...process.env,
        DOTENV_CONFIG_QUIET: "true",
        JWT_SECRET: JWT_SECRET_TEST,
        ADMIN_SESSION_TOKEN_PEPPER:
            PEPPER_ADMIN_TEST,
        REFRESH_TOKEN_PEPPER:
            PEPPER_REFRESH_TEST
    };

    delete env.TRUST_PROXY;

    for (const [key, value] of Object.entries(overrides)) {

        if (value === undefined) {
            delete env[key];
        } else {
            env[key] = value;
        }

    }

    return spawnSync(
        process.execPath,
        [
            "-e",
            "const env = require(process.argv[1]); " +
                "process.stdout.write(JSON.stringify(env.TRUST_PROXY));",
            ENV_MODULE
        ],
        {
            cwd: path.dirname(ENV_MODULE),
            env,
            encoding: "utf8",
            timeout: 30000
        }
    );

}

test(
    "JWT_SECRET ausente o vacio impide iniciar y explica el motivo",
    () => {

        for (const secret of [undefined, ""]) {

            const result =
                loadEnv({
                    JWT_SECRET: secret
                });

            assert.equal(result.status, 1);
            assert.match(
                result.stderr,
                /JWT_SECRET es obligatorio/
            );

        }

    }
);

test(
    "TRUST_PROXY es false por defecto y acepta booleanos y saltos",
    () => {

        for (const [input, expected] of [
            [undefined, false],
            ["false", false],
            ["true", true],
            ["1", 1],
            ["0", 0]
        ]) {

            const result =
                loadEnv({
                    TRUST_PROXY: input
                });

            assert.equal(result.status, 0);
            assert.equal(
                JSON.parse(result.stdout),
                expected
            );

        }

    }
);

test(
    "TRUST_PROXY mal formado impide iniciar",
    () => {

        const result =
            loadEnv({
                TRUST_PROXY: "yes"
            });

        assert.equal(result.status, 1);
        assert.match(
            result.stderr,
            /TRUST_PROXY inválido/
        );

    }
);
