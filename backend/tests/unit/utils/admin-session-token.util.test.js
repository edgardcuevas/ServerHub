/**
 * UTILIDAD CRIPTOGRAFICA DEL TOKEN DE SESION
 * ADMINISTRATIVA.
 *
 * No depende de PostgreSQL: solo de crypto y de la variable
 * de entorno. El pepper se lee en cada llamada y no se
 * exporta, de modo que un require temprano no fija el valor y
 * las pruebas pueden aislar peppers distintos.
 *
 * Ninguna prueba imprime token, hash ni pepper.
 */

const {
    test,
    beforeEach,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const RUTA_UTIL =
    require.resolve(
        "../../../src/utils/" +
            "admin-session-token.util"
    );

const PEPPER_VALIDO =
    "a".repeat(64);

const OTRO_PEPPER =
    "b".repeat(64);

/**
 * Se guarda el valor original para restaurarlo: process.env
 * es global y contaminaria a otros archivos del mismo
 * proceso.
 */
let pepperOriginal =
    process.env.ADMIN_SESSION_TOKEN_PEPPER;

function fijarPepper(valor) {
    if (valor === undefined) {
        delete process.env
            .ADMIN_SESSION_TOKEN_PEPPER;
        return;
    }
    process.env
        .ADMIN_SESSION_TOKEN_PEPPER =
        valor;
}

function cargarUtil() {
    delete require.cache[RUTA_UTIL];
    return require(RUTA_UTIL);
}

beforeEach(() => {
    fijarPepper(PEPPER_VALIDO);
});

after(() => {
    fijarPepper(pepperOriginal);
    delete require.cache[RUTA_UTIL];
});

/**
 * CASOS 1 y 2.
 */
test(
    "genera tokens de 64 hexadecimales y distintos entre llamadas",
    () => {

        const {
            generateAdminSessionToken
        } = cargarUtil();

        const a =
            generateAdminSessionToken();
        const b =
            generateAdminSessionToken();

        assert.equal(a.length, 64);
        assert.match(a, /^[a-f0-9]{64}$/);
        assert.equal(b.length, 64);
        assert.notEqual(
            a, b,
            "dos llamadas no pueden " +
            "devolver el mismo token"
        );

    }
);

/**
 * CASOS 3, 4 y 5.
 */
test(
    "el hash es determinista, cambia con el pepper y es 64 hex minúsculos",
    () => {

        const {
            hashAdminSessionToken
        } = cargarUtil();

        const token = "1".repeat(64);

        const h1 =
            hashAdminSessionToken(token);
        const h2 =
            hashAdminSessionToken(token);

        assert.equal(
            h1, h2,
            "mismo token y pepper, mismo hash"
        );

        assert.equal(h1.length, 64);
        assert.match(h1, /^[a-f0-9]{64}$/);

        fijarPepper(OTRO_PEPPER);
        const h3 =
            hashAdminSessionToken(token);

        assert.notEqual(
            h1, h3,
            "otro pepper, otro hash"
        );

        assert.equal(
            h3.length, 64
        );

        assert.notEqual(
            h1, token,
            "el hash no es el token"
        );

    }
);

/**
 * CASOS 6, 7 y 8: token con formato invalido.
 */
test(
    "rechaza tokens con formato inválido",
    () => {

        const {
            hashAdminSessionToken
        } = cargarUtil();

        const invalidos = [
            "",
            "   ",
            "corta",
            "z".repeat(64),
            "a".repeat(63),
            "a".repeat(65),
            "a".repeat(64) + "b",
            null,
            undefined,
            123,
            {},
            [],
            true
        ];

        for (
            const valor of invalidos
        ) {

            const etiqueta =
                typeof valor ===
                    "string"
                    ? "len " +
                        String(valor.length)
                    : typeof valor;

            assert.throws(
                () =>
                    hashAdminSessionToken(
                        valor
                    ),
                {
                    message:
                        "Token de sesión " +
                        "administrativa inválido"
                },
                "deberia rechazar: " +
                etiqueta
            );

        }

    }
);

/**
 * CASO 9: pepper ausente.
 */
test(
    "pepper ausente produce el error fijo de configuración",
    () => {

        fijarPepper(undefined);

        const {
            hashAdminSessionToken
        } = cargarUtil();

        assert.throws(
            () =>
                hashAdminSessionToken(
                    "a".repeat(64)
                ),
            {
                message:
                    "Configuración de sesión " +
                    "administrativa inválida"
            }
        );

    }
);

/**
 * CASO 10: pepper invalido.
 */
test(
    "pepper inválido produce el error fijo de configuración",
    () => {

        const invalidos = [
            "",
            "   ",
            "corto",
            "z".repeat(64),
            "a".repeat(63),
            "no-es-hex-".repeat(10)
        ];

        const {
            hashAdminSessionToken
        } = cargarUtil();

        for (
            const valor of invalidos
        ) {

            fijarPepper(valor);

            assert.throws(
                () =>
                    hashAdminSessionToken(
                        "a".repeat(64)
                    ),
                {
                    message:
                        "Configuración de " +
                        "sesión administrativa " +
                        "inválida"
                },
                "deberia rechazar len " +
                String(valor.length)
            );

        }

    }
);

/**
 * El pepper no puede coincidir con JWT_SECRET.
 */
test(
    "pepper igual a JWT_SECRET se rechaza",
    () => {

        const jwtOriginal =
            process.env.JWT_SECRET;

        process.env.JWT_SECRET =
            PEPPER_VALIDO;

        try {

            fijarPepper(PEPPER_VALIDO);

            const {
                hashAdminSessionToken
            } = cargarUtil();

            assert.throws(
                () =>
                    hashAdminSessionToken(
                        "a".repeat(64)
                    ),
                {
                    message:
                        "Configuración de " +
                        "sesión administrativa " +
                        "inválida"
                }
            );

        } finally {

            if (jwtOriginal === undefined) {
                delete process.env.JWT_SECRET;
            } else {
                process.env.JWT_SECRET =
                    jwtOriginal;
            }

        }

    }
);

/**
 * CASOS 11 y 12: los errores no filtran nada.
 */
test(
    "los errores no incluyen el token ni el pepper",
    () => {

        const token =
            "9".repeat(64);

        const {
            hashAdminSessionToken
        } = cargarUtil();

        // Token con formato invalido.
        const tokenMalo =
            "no-es-un-token";

        let e1;
        try {
            hashAdminSessionToken(tokenMalo);
        } catch (e) {
            e1 = e;
        }

        assert.ok(e1);
        assert.ok(
            !e1.message.includes(
                tokenMalo
            ),
            "el error no lleva el token"
        );

        // Pepper ausente.
        fijarPepper(undefined);

        let e2;
        try {
            hashAdminSessionToken(token);
        } catch (e) {
            e2 = e;
        }

        assert.ok(e2);
        assert.ok(
            !e2.message.includes(token)
        );
        assert.ok(
            !e2.message.includes(
                PEPPER_VALIDO
            )
        );

        assert.equal(
            e2.message,
            "Configuración de sesión " +
            "administrativa inválida"
        );

    }
);

/**
 * CASO 13: la utilidad no imprime nada.
 */
test(
    "la utilidad no imprime secretos",
    () => {

        fijarPepper(PEPPER_VALIDO);

        const {
            generateAdminSessionToken,
            hashAdminSessionToken
        } = cargarUtil();

        const logOriginal = console.log;
        const errorOriginal = console.error;
        const warnOriginal = console.warn;

        const capturado = [];

        console.log = (...a) =>
            capturado.push(["log", a]);
        console.error = (...a) =>
            capturado.push(["error", a]);
        console.warn = (...a) =>
            capturado.push(["warn", a]);

        let token, hash;

        try {

            token =
                generateAdminSessionToken();
            hash =
                hashAdminSessionToken(token);

            // Tambien en los caminos de error.
            try {
                hashAdminSessionToken("malo");
            } catch (e) {
                // esperado
            }

        } finally {

            console.log = logOriginal;
            console.error = errorOriginal;
            console.warn = warnOriginal;

        }

        assert.equal(
            capturado.length,
            0,
            "no debe imprimir nada"
        );

        /**
         * Se comprueba solo lo impreso. El token y el hash
         * existen en memoria pero no en la salida, y el
         * pepper no debe aparecer en ninguna.
         */
        const impreso =
            JSON.stringify(capturado);

        assert.ok(
            !impreso.includes(
                PEPPER_VALIDO
            ),
            "el pepper no puede " +
            "aparecer en la salida"
        );

        assert.ok(
            !impreso.includes(token),
            "el token no puede " +
            "aparecer en la salida"
        );

        assert.ok(
            !impreso.includes(hash),
            "el hash no puede " +
            "aparecer en la salida"
        );

    }
);

/**
 * CASO 14: el pepper no se exporta.
 */
test(
    "el módulo no exporta el pepper ni internals",
    () => {

        const util = cargarUtil();

        assert.deepEqual(
            Object.keys(util).sort(),
            [
                "generateAdminSessionToken",
                "hashAdminSessionToken"
            ],
            "solo las dos funciones publicas"
        );

        const serializado =
            JSON.stringify(util);

        assert.ok(
            !serializado.includes(
                PEPPER_VALIDO
            )
        );

    }
);

/**
 * CASO 15: no depende de PostgreSQL.
 */
test(
    "cargar la utilidad no abre ninguna conexión a la base",
    () => {

        const cargados =
            Object.keys(require.cache)
                .filter(
                    k => k.includes(
                        "config" +
                        require("path").sep +
                        "db"
                    )
                );

        assert.deepEqual(
            cargados, [],
            "config/db no debe cargarse"
        );

    }
);

/**
 * Un token de 64 hex se acepta, porque es lo que produce
 * generateAdminSessionToken. El caso contrario ya esta
 * cubierto arriba.
 */
test(
    "el token generado por la utilidad se hashea sin error",
    () => {

        const {
            generateAdminSessionToken,
            hashAdminSessionToken
        } = cargarUtil();

        const token =
            generateAdminSessionToken();
        const hash =
            hashAdminSessionToken(token);

        assert.notEqual(token, hash);
        assert.match(hash, /^[a-f0-9]{64}$/);

    }
);
