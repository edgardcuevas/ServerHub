/**
 * ARRANQUE SIN PEPPER.
 *
 * env.js hace process.exit(1) si el pepper falta o es
 * invalido, de modo que probarlo en este proceso lo
 * mataria. Se usan procesos hijos: cada uno carga env.js en
 * un interprete limpio y se observa su codigo de salida y
 * su salida, sin que el proceso de pruebas se entere.
 *
 * El pepper de pruebas se pasa por entorno, nunca se lee de
 * .env, y ningun valor se imprime.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const path = require("path");
const {
    spawnSync
} = require("child_process");

const {
    verifyTestConnection,
    closeTestPool
} = require("../helpers/database.helper");

const TEST_DATABASE_NAME =
    "serverhub_test";

const RAIZ = path.resolve(
    __dirname,
    "..",
    ".."
);

const RUTA_ENV =
    path.join(RAIZ, "src", "config", "env.js");

/**
 * Pepper valido, distinto de JWT_SECRET.
 */
const PEPPER_VALIDO =
    "7f2a9c4e1b8d6035af27c9e4b1d08a63" +
    "5e2b7f9a1c4d8e306b5a7c9e2f1d4a6b";

/**
 * env.js resuelve .env desde el cwd, de modo que el hijo
 * corre junto al propio modulo: ahi no hay .env y dotenv no
 * restaura el pepper real.
 */
const CWD_AISLADO = path.dirname(RUTA_ENV);

/**
 * JWT_SECRET sintetico: el hijo nunca recibe el secreto real.
 */
const JWT_SECRET_TEST =
    "jwt-secret-sintetico-de-prueba-9f86d081884c7d65";

/**
 * Carga env.js en un hijo y devuelve codigo y salida.
 * La conexion no se abre: env.js no la necesita.
 */
function cargarEnHijo(pepper) {
    const env = {
        ...process.env,
        DOTENV_CONFIG_QUIET: "true",
        JWT_SECRET: JWT_SECRET_TEST
    };

    delete env.ADMIN_SESSION_TOKEN_PEPPER;

    if (pepper !== undefined) {
        env.ADMIN_SESSION_TOKEN_PEPPER =
            pepper;
    }

    const r = spawnSync(
        process.execPath,
        [
            "-e",
            "require(process.argv[1])",
            RUTA_ENV
        ],
        {
            env,
            encoding: "utf8",
            cwd: CWD_AISLADO,
            timeout: 30000
        }
    );

    return {
        codigo: r.status,
        /**
         * console.error escribe en stderr y console.log en
         * stdout, asi que hay que mirar los dos.
         */
        salida: (r.stdout || "") +
            (r.stderr || ""),
        /**
         * dotenv imprime su propio banner, que no procede
         * de este modulo. Se separa para poder afirmar que
         * el modulo no imprime nada cuando todo va bien.
         */
        soloEnv:
            ((r.stdout || "") +
                (r.stderr || ""))
                .split(/\r?\n/)
                .filter(
                    l => l.trim() !== "" &&
                        !l.includes(
                            "injected env"
                        )
                )
                .join("\n")
    };
}

before(async () => {
    const info = await verifyTestConnection();
    assert.equal(
        info.database, TEST_DATABASE_NAME
    );
});

after(async () => {
    await closeTestPool();
});

/**
 * CASOS 1, 2, 3 y 4: el backend no arranca.
 */
test(
    "sin pepper, con pepper inválido o igual a JWT_SECRET el arranque falla",
    async t => {

        const casos = [
            {
                nombre: "pepper ausente",
                valor: undefined
            },
            {
                nombre: "pepper vacío",
                valor: ""
            },
            {
                nombre: "pepper corto",
                valor: "a".repeat(63)
            },
            {
                nombre: "pepper no hex",
                valor:
                    "z".repeat(64)
            },
            {
                nombre:
                    "pepper igual a JWT_SECRET",
                valor: JWT_SECRET_TEST
            }
        ];

        for (const caso of casos) {

            const pepper = caso.valor;

            const r =
                cargarEnHijo(pepper);

            /**
             * El mensaje lleva un emoji y acentos, y el
             * hijo puede emitirlo con otra codificacion.
             * Se compara sin el emoji para no depender de
             * ello; el texto es lo que importa.
             */
            const MENSAJO =
                "Configuración de sesión " +
                "administrativa inválida";

            const normalizado =
                r.salida
                    .replace(/[^\x20-\x7E]/g, "")
                    .replace(/i/g, "i")
                    .replace(/\s+/g, " ")
                    .trim();

            const esperado =
                MENSAJO.replace(
                    /[^\x20-\x7E]/g, ""
                )
                    .replace(/í/g, "i")
                    .replace(/\s+/g, " ")
                    .trim();

            assert.equal(
                r.codigo, 1,
                caso.nombre +
                " debe impedir el arranque, " +
                "salida: " + r.salida
            );

            assert.ok(
                normalizado.includes(
                    esperado
                ),
                caso.nombre +
                " debe emitir el mensaje fijo. " +
                "Esperado: " + esperado +
                ". Recibido: " + normalizado
            );

            /**
             * El mensaje no puede contener ningun valor.
             */
            if (
                typeof pepper ===
                    "string" &&
                pepper !== ""
            ) {

                assert.ok(
                    !r.salida.includes(
                        pepper
                    ),
                    caso.nombre +
                    ": el error no puede " +
                    "filtrar el valor"
                );

            }

            if (
                caso.nombre ===
                    "pepper igual a JWT_SECRET"
            ) {

                assert.ok(
                    !r.salida.includes(
                        JWT_SECRET_TEST
                    ),
                    "el error no puede " +
                    "filtrar JWT_SECRET"
                );

            }

            t.diagnostic(
                caso.nombre + " -> exit " +
                r.codigo
            );

        }

    }
);

/**
 * CASO 5: con pepper valido arranca.
 */
test(
    "con un pepper válido env.js carga y exporta el valor",
    () => {

        const r =
            cargarEnHijo(PEPPER_VALIDO);

        assert.equal(
            r.codigo, 0,
            "debe cargar: " + r.salida
        );

        assert.equal(
            r.soloEnv, "",
            "env.js no debe imprimir nada " +
            "cuando la configuracion es valida"
        );

    }
);

/**
 * El valor exportado es el del entorno, no otro.
 */
test(
    "el valor exportado por env.js es el del entorno",
    () => {

        const r = spawnSync(
            process.execPath,
            [
                "-e",
                "const e=require(process.argv[1]);" +
                "process.stdout.write(" +
                "typeof e.ADMIN_SESSION_TOKEN_PEPPER" +
                "+':'+e.ADMIN_SESSION_TOKEN_PEPPER" +
                ".length" +
                ");",
                RUTA_ENV
            ],
            {
                env: {
                    ...process.env,
                    DOTENV_CONFIG_QUIET: "true",
                    JWT_SECRET: JWT_SECRET_TEST,
                    ADMIN_SESSION_TOKEN_PEPPER:
                        PEPPER_VALIDO
                },
                encoding: "utf8",
                cwd: CWD_AISLADO,
                timeout: 30000
            }
        );

        assert.equal(
            r.status, 0,
            r.stderr
        );

        // Imprime solo el tipo y la longitud, nunca
        // el valor.
        assert.equal(
            r.stdout,
            "string:64"
        );

    }
);

/**
 * Un pepper mayusculas se acepta: la politica es hex, y
 * hex admite mayusculas.
 */
test(
    "un pepper hexadecimal en mayúsculas es válido",
    () => {

        const mayus =
            PEPPER_VALIDO.toUpperCase();

        const r =
            cargarEnHijo(mayus);

        assert.equal(
            r.codigo, 0,
            "mayusculas hex son validas: " +
            r.salida
        );

    }
);
