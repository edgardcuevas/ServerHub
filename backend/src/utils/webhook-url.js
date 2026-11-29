const dns = require("dns").promises;
const net = require("net");

/**
 * Validacion de URLs de webhook.
 *
 * La URL la escribe el usuario y la llama el backend, asi que es
 * un SSRF en potencia: sin filtro se puede apuntar a
 * 127.0.0.1, a la red interna o al endpoint de metadatos de la
 * nube (169.254.169.254).
 *
 * Se valida al crear el canal y otra vez en cada envio, porque
 * el DNS puede cambiar entre ambos momentos (DNS rebinding).
 */

const PRIVATE_MESSAGE =
    "La URL del webhook no puede apuntar a una dirección privada";

const PROTOCOL_MESSAGE =
    "La URL del webhook debe usar http o https";

const HTTPS_MESSAGE =
    "La URL del webhook debe usar https en producción";

const INVALID_MESSAGE =
    "La URL del webhook no es válida";

/**
 * Rangos IPv4/IPv6 que no deben ser alcanzables desde un webhook.
 * Se comparan como bytes para no depender de expresiones
 * regulares fragiles.
 */
function ipv4ToBytes(address) {

    return address
        .split(".")
        .map((part) => Number(part));

}

function isPrivateIpv4(address) {

    const bytes = ipv4ToBytes(address);

    if (bytes.length !== 4 || bytes.some((b) => !Number.isInteger(b))) {
        return true;
    }

    const [a, b] = bytes;

    // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
    if (a === 0 || a === 10 || a === 127) return true;

    // 169.254.0.0/16 (link-local y metadatos de la nube)
    if (a === 169 && b === 254) return true;

    // 172.16.0.0/12
    if (a === 172 && b >= 16 && b <= 31) return true;

    // 192.168.0.0/16
    if (a === 192 && b === 168) return true;

    // 100.64.0.0/10 (CGNAT)
    if (a === 100 && b >= 64 && b <= 127) return true;

    // 192.0.0.0/24 (asignaciones IETF), 192.88.99.0/24 (6to4)
    if (a === 192 && (b === 0 || b === 88)) return true;

    // 198.18.0.0/15 (benchmark) y 198.51.100.0/24 (TEST-NET-2)
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;

    // 203.0.113.0/24 (TEST-NET-3)
    if (a === 203 && b === 0 && bytes[2] === 113) return true;

    // 224.0.0.0/4 (multicast) y 240.0.0.0/4 (reservado)
    if (a >= 224) return true;

    return false;

}

function isPrivateIpv6(address) {

    const normalized = address.toLowerCase();

    if (normalized === "::" || normalized === "::1") return true;

    // fc00::/7 (unique local)
    if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true;

    // fe80::/10 (link-local) y fec0::/10 (site-local)
    if (/^fe[89abcf][0-9a-f]:/.test(normalized)) return true;

    /**
     * Cualquier IPv4 mapeada (::ffff:...) se rechaza: es una
     * representacion poco habitual y bloquearla entera evita
     * tener que distinguir la forma decimal de la hexadecimal.
     */
    if (normalized.startsWith("::ffff:")) return true;

    return false;

}

/**
 * @param {string} address
 * @returns {boolean} true si la direccion no debe ser alcanzable.
 */
function isPrivateIp(address) {

    const family = net.isIP(address);

    if (family === 4) return isPrivateIpv4(address);

    if (family === 6) return isPrivateIpv6(address);

    // Si no es una IP valida, se trata como no segura.
    return true;

}

/**
 * Resuelve el host y comprueba que ninguna de sus direcciones sea
 * privada. Se usa `all: true` porque un host puede resolver a
 * varias y basta una interna para que el envio sea peligroso.
 *
 * @param {string} rawUrl
 * @returns {Promise<URL>}
 */
async function assertSafeWebhookUrl(rawUrl) {

    let url;

    try {

        url = new URL(rawUrl);

    } catch (error) {

        const failure = new Error(INVALID_MESSAGE);
        failure.statusCode = 400;
        throw failure;

    }

    if (!["http:", "https:"].includes(url.protocol)) {

        const failure = new Error(PROTOCOL_MESSAGE);
        failure.statusCode = 400;
        throw failure;

    }

    if (
        process.env.NODE_ENV === "production" &&
        url.protocol !== "https:"
    ) {

        const failure = new Error(HTTPS_MESSAGE);
        failure.statusCode = 400;
        throw failure;

    }

    const host = url.hostname;
    const addressHost =
        host.startsWith("[") &&
        host.endsWith("]")
            ? host.slice(1, -1)
            : host;

    if (
        addressHost === "" ||
        addressHost === "localhost" ||
        addressHost.endsWith(".localhost")
    ) {

        const failure = new Error(PRIVATE_MESSAGE);
        failure.statusCode = 400;
        throw failure;

    }

    let addresses;

    try {

        addresses = net.isIP(addressHost)
            ? [{ address: addressHost }]
            : await dns.lookup(
                addressHost,
                { all: true }
            );

    } catch (error) {

        /**
         * Un host que no resuelve no es una URL utilizable. Se
         * responde 400 y no 500 para que el formulario muestre
         * el problema real.
         */
        const failure = new Error(INVALID_MESSAGE);
        failure.statusCode = 400;
        throw failure;

    }

    if (addresses.length === 0) {

        const failure = new Error(INVALID_MESSAGE);
        failure.statusCode = 400;
        throw failure;

    }

    for (const entry of addresses) {

        if (isPrivateIp(entry.address)) {

            const failure = new Error(PRIVATE_MESSAGE);
            failure.statusCode = 400;
            throw failure;

        }

    }

    return url;

}

module.exports = {
    assertSafeWebhookUrl,
    isPrivateIp,
    PRIVATE_MESSAGE,
    PROTOCOL_MESSAGE,
    HTTPS_MESSAGE,
    INVALID_MESSAGE
};
