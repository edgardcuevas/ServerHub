const net =
    require("net");
const {
    domainToASCII
} = require("url");

const MAX_DOMAIN_LENGTH = 253;
const LABEL_PATTERN =
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED_TLDS =
    new Set([
        "local",
        "internal",
        "localhost",
        "test",
        "invalid",
        "example"
    ]);

function normalizeApplicationDomain(value) {
    if (typeof value !== "string") {
        return null;
    }

    let input =
        value.trim().toLowerCase();

    if (input.endsWith(".")) {
        input = input.slice(0, -1);
    }

    if (
        input.length === 0 ||
        input.length > MAX_DOMAIN_LENGTH ||
        /[\s/\\:?#@]/.test(input)
    ) {
        return null;
    }

    const ascii =
        domainToASCII(input);

    if (
        !ascii ||
        ascii.length > MAX_DOMAIN_LENGTH ||
        net.isIP(ascii)
    ) {
        return null;
    }

    const labels =
        ascii.split(".");

    if (labels.length < 2) {
        return null;
    }

    if (
        labels.some(
            label => !LABEL_PATTERN.test(label)
        )
    ) {
        return null;
    }

    const tld =
        labels[labels.length - 1];

    if (
        RESERVED_TLDS.has(tld) ||
        !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(
            tld
        )
    ) {
        return null;
    }

    return ascii;
}

function isValidApplicationDomain(value) {
    return (
        normalizeApplicationDomain(value) !==
        null
    );
}

module.exports = {
    normalizeApplicationDomain,
    isValidApplicationDomain
};
