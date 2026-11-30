const test =
    require("node:test");
const assert =
    require("node:assert/strict");
const {
    verifyDomainPointsTo
} = require(
    "../../../src/services/dns-verification.service"
);

test(
    "acepta cuando el DNS apunta a la IP esperada",
    async () => {
        const result =
            await verifyDomainPointsTo(
                "app.ejemplo.com",
                ["203.0.113.10"],
                {
                    resolve4: async () => [
                        "203.0.113.10"
                    ],
                    resolve6: async () => []
                }
            );

        assert.equal(result.ok, true);
        assert.equal(result.reason, "OK");
    }
);

test(
    "rechaza cuando el DNS apunta a otra IP",
    async () => {
        const result =
            await verifyDomainPointsTo(
                "app.ejemplo.com",
                ["203.0.113.10"],
                {
                    resolve4: async () => [
                        "198.51.100.5"
                    ],
                    resolve6: async () => []
                }
            );

        assert.equal(result.ok, false);
        assert.equal(result.reason, "MISMATCH");
        assert.deepEqual(
            result.addresses,
            ["198.51.100.5"]
        );
    }
);

test(
    "rechaza cuando no hay IP esperada",
    async () => {
        const result =
            await verifyDomainPointsTo(
                "app.ejemplo.com",
                [],
                {
                    resolve4: async () => [
                        "203.0.113.10"
                    ],
                    resolve6: async () => []
                }
            );

        assert.equal(result.ok, false);
        assert.equal(result.reason, "NO_EXPECTED_IP");
    }
);
