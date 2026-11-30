const dns =
    require("dns").promises;
const {
    normalizeIpAddress
} = require(
    "../utils/ip.util"
);

const IGNORED_DNS_ERRORS =
    new Set([
        "ENODATA",
        "ENOTFOUND",
        "ENOTIMP",
        "ESERVFAIL",
        "EREFUSED"
    ]);

async function resolveDomainAddresses(
    domain,
    dependencies = {}
) {
    const resolve4 =
        dependencies.resolve4 ||
        dns.resolve4;
    const resolve6 =
        dependencies.resolve6 ||
        dns.resolve6;
    const results =
        await Promise.allSettled([
            resolve4(domain),
            resolve6(domain)
        ]);
    const addresses =
        new Set();
    const errors =
        [];

    for (const result of results) {
        if (result.status === "fulfilled") {
            for (const address of result.value || []) {
                const normalized =
                    normalizeIpAddress(address);

                if (normalized) {
                    addresses.add(normalized);
                }
            }
            continue;
        }

        if (
            !IGNORED_DNS_ERRORS.has(
                result.reason?.code
            )
        ) {
            errors.push(result.reason);
        }
    }

    return {
        addresses:
            [...addresses],
        errors
    };
}

async function verifyDomainPointsTo(
    domain,
    expectedIps,
    dependencies = {}
) {
    const expected =
        [
            ...new Set(
                (expectedIps || [])
                    .map(normalizeIpAddress)
                    .filter(Boolean)
            )
        ];

    if (expected.length === 0) {
        return {
            ok: false,
            reason: "NO_EXPECTED_IP",
            expected,
            addresses: []
        };
    }

    const {
        addresses,
        errors
    } =
        await resolveDomainAddresses(
            domain,
            dependencies
        );

    if (addresses.length === 0) {
        return {
            ok: false,
            reason:
                errors.length > 0
                    ? "DNS_ERROR"
                    : "NO_ADDRESSES",
            expected,
            addresses,
            error:
                errors[0]?.message ||
                null
        };
    }

    const ok =
        addresses.some(address =>
            expected.includes(address)
        );

    return {
        ok,
        reason: ok ? "OK" : "MISMATCH",
        expected,
        addresses
    };
}

module.exports = {
    resolveDomainAddresses,
    verifyDomainPointsTo
};
