const net =
    require("net");

function normalizeIpAddress(value) {
    if (typeof value !== "string") {
        return null;
    }

    let address =
        value.trim();

    if (
        address.startsWith("[") &&
        address.endsWith("]")
    ) {
        address =
            address.slice(1, -1);
    }

    if (
        address
            .toLowerCase()
            .startsWith("::ffff:")
    ) {
        address =
            address.slice(7);
    }

    return net.isIP(address)
        ? address.toLowerCase()
        : null;
}

module.exports = {
    normalizeIpAddress
};
