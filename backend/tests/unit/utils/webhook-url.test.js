const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    isPrivateIp,
    assertSafeWebhookUrl
} = require(
    "../../../src/utils/webhook-url"
);

test(
    "reconoce direcciones IPv4 privadas y reservadas",
    () => {

        const privadas = [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.10",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "224.0.0.1",
            "192.0.2.1",
            "192.88.99.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1"
        ];

        for (const direccion of privadas) {

            assert.equal(
                isPrivateIp(direccion),
                true,
                direccion
            );

        }

    }
);

test(
    "deja pasar direcciones IPv4 publicas",
    () => {

        for (const direccion of ["8.8.8.8", "1.1.1.1", "93.184.216.34"]) {

            assert.equal(
                isPrivateIp(direccion),
                false,
                direccion
            );

        }

    }
);

test(
    "reconoce direcciones IPv6 privadas",
    () => {

        for (const direccion of ["::1", "::", "fc00::1", "fd12::1", "fe80::1"]) {

            assert.equal(
                isPrivateIp(direccion),
                true,
                direccion
            );

        }

    }
);

test(
    "deja pasar una IPv6 publica",
    () => {

        assert.equal(
            isPrivateIp("2001:4860:4860::8888"),
            false
        );

    }
);

test(
    "rechaza protocolos distintos de http y https",
    async () => {

        await assert.rejects(
            () => assertSafeWebhookUrl("ftp://example.com/hook"),
            /http o https/
        );

    }
);

test(
    "rechaza localhost y direcciones privadas literales",
    async () => {

        const urls = [
            "http://localhost:3000/hook",
            "http://127.0.0.1/hook",
            "http://169.254.169.254/latest/meta-data",
            "http://10.0.0.5/hook",
            "http://192.168.0.10/hook",
            "http://[::1]/hook"
        ];

        for (const url of urls) {

            await assert.rejects(
                () => assertSafeWebhookUrl(url),
                /privada/,
                url
            );

        }

    }
);

test(
    "acepta una IP publica sin consultar DNS",
    async () => {

        const url = await assertSafeWebhookUrl(
            "https://93.184.216.34/hook"
        );

        assert.equal(url.hostname, "93.184.216.34");

    }
);

test(
    "rechaza una URL mal formada",
    async () => {

        await assert.rejects(
            () => assertSafeWebhookUrl("no es una url"),
            /no es válida/
        );

    }
);

test(
    "en produccion exige https",
    async () => {

        const anterior = process.env.NODE_ENV;

        process.env.NODE_ENV = "production";

        try {

            await assert.rejects(
                () => assertSafeWebhookUrl("http://93.184.216.34/hook"),
                /https en producción/
            );

        } finally {

            process.env.NODE_ENV = anterior;

        }

    }
);
