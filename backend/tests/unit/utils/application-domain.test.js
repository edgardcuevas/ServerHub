const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const {
    normalizeApplicationDomain,
    isValidApplicationDomain
} = require(
    "../../../src/utils/application-domain.util"
);

test(
    "normaliza dominios válidos",
    () => {
        assert.equal(
            normalizeApplicationDomain(
                "App.Ejemplo.com."
            ),
            "app.ejemplo.com"
        );
        assert.equal(
            isValidApplicationDomain(
                "app.ejemplo.com"
            ),
            true
        );
    }
);

test(
    "rechaza dominios inválidos",
    () => {
        for (const value of [
            "localhost",
            "127.0.0.1",
            "*.ejemplo.com",
            "app",
            "app.ejemplo.test",
            "https://app.ejemplo.com",
            "app ejemplo.com",
            "app..ejemplo.com"
        ]) {
            assert.equal(
                isValidApplicationDomain(value),
                false,
                value
            );
        }
    }
);
