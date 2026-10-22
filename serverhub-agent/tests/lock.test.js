/**
 * Lock del agente: un proceso muerto no debe bloquear el reinicio.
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
    crearLock,
    esLockObsoleto,
    leerPid,
    procesoVivo
} = require(
    "../src/utils/lock"
);

const temporales = [];

function crearDirectorio() {

    const directorio =
        fs.mkdtempSync(
            path.join(
                os.tmpdir(),
                "serverhub-lock-"
            )
        );

    temporales.push(directorio);

    return directorio;

}

function crearRuta() {

    return path.join(
        crearDirectorio(),
        "serverhub-agent.lock"
    );

}

afterEach(() => {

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
    "lee un PID valido con espacios",
    () => {

        const ruta = crearRuta();

        fs.writeFileSync(ruta, " 1234\n");

        assert.equal(leerPid(ruta), 1234);

    }
);

test(
    "un contenido corrupto no se interpreta como PID",
    () => {

        const ruta = crearRuta();

        fs.writeFileSync(ruta, "no-es-un-pid");

        assert.equal(leerPid(ruta), null);

    }
);

test(
    "detecta el proceso actual como vivo",
    () => {

        assert.equal(
            procesoVivo(process.pid),
            true
        );

    }
);

test(
    "un PID inexistente no esta vivo",
    () => {

        assert.equal(
            procesoVivo(999999999),
            false
        );

    }
);

test(
    "un lock con un PID muerto es obsoleto",
    () => {

        const ruta = crearRuta();

        fs.writeFileSync(ruta, "999999999");

        assert.equal(
            esLockObsoleto(ruta),
            true
        );

    }
);

test(
    "un lock con el PID actual no es obsoleto",
    () => {

        const ruta = crearRuta();

        fs.writeFileSync(
            ruta,
            process.pid.toString()
        );

        assert.equal(
            esLockObsoleto(ruta),
            false
        );

    }
);

test(
    "crearLock crea runtime y escribe el PID actual",
    () => {

        const ruta = path.join(
            crearDirectorio(),
            "runtime",
            "serverhub-agent.lock"
        );

        crearLock(ruta);

        assert.equal(
            fs.readFileSync(ruta, "utf8"),
            process.pid.toString()
        );

        fs.unlinkSync(ruta);

    }
);
