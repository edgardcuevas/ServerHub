/**
 * Credenciales del agente: ruta portable y permisos del secreto.
 */

const {
    test,
    afterEach
} = require("node:test");

const assert =
    require("node:assert/strict");

const fs =
    require("node:fs");

const os =
    require("node:os");

const path =
    require("node:path");

const {
    loadCredentials,
    saveCredentials,
    clearCredentials,
    getCredentialsPath,
    resolverRutaCredenciales
} = require(
    "../src/services/credentials.service"
);

const ENV_ORIGINAL =
    process.env.SERVERHUB_CREDENTIALS_PATH;

const temporales = [];

function crearDirectorio() {

    const directorio =
        fs.mkdtempSync(
            path.join(
                os.tmpdir(),
                "serverhub-creds-"
            )
        );

    temporales.push(directorio);

    return directorio;

}

function usarRuta(directorio) {

    const ruta =
        path.join(
            directorio,
            "anidado",
            "credentials.json"
        );

    process.env.SERVERHUB_CREDENTIALS_PATH =
        ruta;

    return ruta;

}

afterEach(() => {

    if (ENV_ORIGINAL === undefined) {

        delete process.env
            .SERVERHUB_CREDENTIALS_PATH;

    } else {

        process.env.SERVERHUB_CREDENTIALS_PATH =
            ENV_ORIGINAL;

    }

    for (
        const directorio of
        temporales.splice(0)
    ) {

        fs.rmSync(
            directorio,
            {
                recursive: true,
                force: true
            }
        );

    }

});

test(
    "la variable de entorno manda sobre las rutas por defecto",
    () => {

        const directorio =
            crearDirectorio();

        const ruta =
            usarRuta(directorio);

        assert.equal(
            getCredentialsPath(),
            path.resolve(ruta)
        );

    }
);

test(
    "guarda y carga las credenciales creando el directorio",
    () => {

        const ruta =
            usarRuta(crearDirectorio());

        saveCredentials(
            "agt_1234567890abcd",
            "secreto"
        );

        assert.equal(
            fs.existsSync(ruta),
            true
        );

        assert.deepEqual(
            loadCredentials(),
            {
                agentToken:
                    "agt_1234567890abcd",
                agentSecret:
                    "secreto"
            }
        );

    }
);

test(
    "el fichero de credenciales queda en 0600",
    {
        skip:
            process.platform === "win32"
    },
    () => {

        const ruta =
            usarRuta(crearDirectorio());

        saveCredentials("token", "secreto");

        const modo =
            fs.statSync(ruta).mode & 0o777;

        assert.equal(modo, 0o600);

    }
);

test(
    "corrige un fichero previo con permisos abiertos",
    {
        skip:
            process.platform === "win32"
    },
    () => {

        const ruta =
            usarRuta(crearDirectorio());

        fs.mkdirSync(
            path.dirname(ruta),
            { recursive: true }
        );

        fs.writeFileSync(
            ruta,
            "{}",
            { mode: 0o644 }
        );

        saveCredentials("token", "secreto");

        assert.equal(
            fs.statSync(ruta).mode & 0o777,
            0o600
        );

    }
);

test(
    "clearCredentials vacia el contenido pero conserva el fichero",
    () => {

        const ruta =
            usarRuta(crearDirectorio());

        saveCredentials("token", "secreto");
        clearCredentials();

        assert.equal(fs.existsSync(ruta), true);

        assert.deepEqual(
            loadCredentials(),
            {
                agentToken: "",
                agentSecret: ""
            }
        );

    }
);

test(
    "sin fichero devuelve credenciales vacias",
    () => {

        usarRuta(crearDirectorio());

        assert.deepEqual(
            loadCredentials(),
            {
                agentToken: "",
                agentSecret: ""
            }
        );

    }
);

test(
    "un fallo al crear el directorio da un error explicativo",
    () => {

        const directorio =
            crearDirectorio();

        const archivo =
            path.join(
                directorio,
                "no-es-directorio"
            );

        fs.writeFileSync(archivo, "x");

        process.env.SERVERHUB_CREDENTIALS_PATH =
            path.join(
                archivo,
                "credentials.json"
            );

        assert.throws(
            () =>
                saveCredentials(
                    "token",
                    "secreto"
                ),
            /directorio de credenciales/
        );

    }
);

test(
    "en Windows usa ProgramData",
    () => {

        assert.equal(
            resolverRutaCredenciales({
                platform: "win32",
                envPath: "",
                programData: "C:\\Datos",
                canWrite: () => false
            }),
            "C:\\Datos\\ServerHub\\credentials.json"
        );

    }
);

test(
    "en Linux usa /etc/serverhub cuando puede escribir",
    () => {

        assert.equal(
            resolverRutaCredenciales({
                platform: "linux",
                envPath: "",
                home: "/home/agente",
                canWrite: dir =>
                    dir === "/etc/serverhub"
            }),
            "/etc/serverhub/credentials.json"
        );

    }
);

test(
    "en Linux sin permiso en /etc cae en el home",
    () => {

        assert.equal(
            resolverRutaCredenciales({
                platform: "linux",
                envPath: "",
                home: "/home/agente",
                canWrite: () => false
            }),
            "/home/agente/.serverhub/credentials.json"
        );

    }
);

test(
    "acepta una ruta relativa en la variable de entorno",
    () => {

        assert.equal(
            resolverRutaCredenciales({
                platform: "linux",
                envPath: "datos/creds.json",
                home: "/home/agente",
                canWrite: () => false
            }),
            path.posix.resolve(
                "datos/creds.json"
            )
        );

    }
);
