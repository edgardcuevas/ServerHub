/**
 * El comando de instalacion se copia a una terminal como root.
 * Estas pruebas fijan lo importante: que la URL publica se
 * acepte con IP y con dominio, y que un Host manipulado no
 * termine dentro de un comando de shell.
 */

const {
    test
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    normalizarBaseUrl,
    comandoInstalacion,
    datosInstalacion
} = require(
    "../../../src/services/agent-installer.service"
);

const CLAVE =
    "SHUB-0123456789ABCDEF0123456789ABCDEF";

function peticionFalsa(host, protocolo = "http") {

    return {
        protocol: protocolo,
        get: (nombre) =>
            nombre === "host" ? host : undefined
    };

}

test(
    "acepta una IP con puerto, como en las pruebas locales",
    () => {

        assert.equal(
            normalizarBaseUrl(
                "http://192.168.1.38:3000"
            ),
            "http://192.168.1.38:3000"
        );

    }
);

test(
    "acepta un dominio y quita la barra final",
    () => {

        assert.equal(
            normalizarBaseUrl(
                "https://panel.tudominio.com/"
            ),
            "https://panel.tudominio.com"
        );

    }
);

test(
    "acepta un backend detras de una ruta",
    () => {

        assert.equal(
            normalizarBaseUrl(
                "https://dominio.com/serverhub"
            ),
            "https://dominio.com/serverhub"
        );

    }
);

test(
    "rechaza un Host con caracteres de shell",
    () => {

        assert.equal(
            normalizarBaseUrl(
                "http://evil.com; rm -rf /"
            ),
            null
        );

        assert.equal(
            normalizarBaseUrl(
                "http://host$(id)"
            ),
            null
        );

    }
);

test(
    "rechaza esquemas que no son http o https",
    () => {

        assert.equal(
            normalizarBaseUrl(
                "ftp://dominio.com"
            ),
            null
        );

        assert.equal(
            normalizarBaseUrl(""),
            null
        );

    }
);

test(
    "el comando usa la misma URL para descargar y para --api-url",
    () => {

        const comando =
            comandoInstalacion(
                "http://192.168.1.38:3000",
                CLAVE
            );

        assert.match(
            comando,
            /^curl -fsSL http:\/\/192\.168\.1\.38:3000\/api\/agent\/install\.sh/
        );

        assert.match(
            comando,
            /--api-url http:\/\/192\.168\.1\.38:3000/
        );

        assert.ok(
            comando.includes(
                `--registration-key ${CLAVE}`
            )
        );

    }
);

test(
    "sin clave valida no hay comando",
    () => {

        assert.equal(
            comandoInstalacion(
                "http://192.168.1.38:3000",
                "no-es-una-clave"
            ),
            null
        );

    }
);

test(
    "la URL se toma del Host cuando no hay configuracion",
    () => {

        const datos =
            datosInstalacion(
                peticionFalsa(
                    "192.168.1.38:3000"
                ),
                CLAVE
            );

        assert.equal(
            datos.baseUrl,
            "http://192.168.1.38:3000"
        );

        assert.match(
            datos.command,
            /--api-url http:\/\/192\.168\.1\.38:3000/
        );

    }
);

test(
    "un Host invalido deja el comando en null",
    () => {

        const datos =
            datosInstalacion(
                peticionFalsa(
                    "evil.com; curl x"
                ),
                CLAVE
            );

        assert.equal(
            datos.command,
            null
        );

    }
);
