const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    PREPARATION_STEPS,
    PREPARATION_MODES,
    compareVersions,
    isVersionSupported
} = require(
    "../../../src/utils/preparation-recipe.util"
);

test(
    "la receta mantiene el orden acordado",
    () => {

        assert.deepEqual(
            PREPARATION_STEPS,
            [
                "inspect",
                "packages",
                "docker",
                "docker-service",
                "edge-network",
                "caddy",
                "firewall",
                "deploy-user"
            ]
        );

        assert.deepEqual(
            PREPARATION_MODES,
            ["INSPECT", "FULL"]
        );

    }
);

test(
    "las versiones se comparan por sus tres numeros",
    () => {

        assert.equal(
            compareVersions("1.1.0", "1.0.9"),
            1
        );

        assert.equal(
            compareVersions("1.0.10", "1.0.9"),
            1
        );

        assert.equal(
            compareVersions("1.1.0", "1.1.0"),
            0
        );

        assert.equal(
            compareVersions("1.0.0", "1.1.0"),
            -1
        );

    }
);

test(
    "un sufijo no invalida la parte numerica",
    () => {

        assert.equal(
            compareVersions("1.2.0-beta", "1.1.0"),
            1
        );

        assert.equal(
            compareVersions("1.1.0-rc1", "1.1.0"),
            0
        );

    }
);

test(
    "un texto sin X.Y.Z no se toma por version",
    () => {

        assert.equal(
            compareVersions("0.0.0-test", "1.1.0"),
            -1
        );

        assert.equal(
            compareVersions("desconocida", "1.1.0"),
            null
        );

        assert.equal(
            isVersionSupported("desconocida", "1.1.0"),
            false
        );

    }
);

test(
    "el gate exige la version minima o superior",
    () => {

        assert.equal(
            isVersionSupported("1.1.0", "1.1.0"),
            true
        );

        assert.equal(
            isVersionSupported("1.2.3", "1.1.0"),
            true
        );

        assert.equal(
            isVersionSupported("1.0.1", "1.1.0"),
            false
        );

    }
);
