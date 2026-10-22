/**
 * Login de auth.service y enumeracion de usuarios.
 *
 * Prueba de regresion contra un defecto real: login lanzaba el
 * error "Credenciales invalidas" en cuanto la consulta encontraba
 * cero filas, sin ejecutar bcrypt.compare. Como bcrypt tarda
 * ~100 ms, un correo inexistente respondia mucho mas rapido que
 * uno real, y esa diferencia se mide desde fuera. Permitia
 * enumerar que correos estan registrados aunque las dos
 * respuestas fueran identicas byte a byte.
 *
 * Estas pruebas fijan que el mensaje y el status son los mismos
 * en ambos casos, y que bcrypt se ejecuta SIEMPRE. Eso se
 * comprueba interceptando bcrypt.compare, no midiendo tiempos:
 * un test de tiempos seria inestable y fallaria de forma
 * intermitente en CI.
 *
 * Aislamiento: cada prueba crea sus propios usuarios con correos
 * unicos y la limpieza se limita a sus IDs. Los usuarios de
 * prueba reciben un hash bcrypt REAL, porque createTestUser deja
 * un texto que bcrypt no verifica y falsearia la comparacion.
 */

const {
    test,
    before,
    beforeEach,
    afterEach,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const bcrypt =
    require("bcrypt");

/**
 * database.helper.js debe ser el primer require del archivo.
 * Inyecta la configuracion de la base de pruebas en
 * process.env antes de que se construya el Pool de
 * ../../src/config/db, que es un singleton de modulo.
 */
const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    login,
    register
} = require(
    "../../src/services/auth.service"
);

const TEST_DATABASE_NAME =
    "serverhub_test";

const KNOWN_PASSWORD =
    "Contrasena-de-prueba-1";

/**
 * Coste real del hash de un usuario de prueba. Tiene que ser
 * el mismo que el de la TIMING_EQUALIZER_HASH del servicio
 * (12) para que los dos caminos de login cuesten lo mismo.
 */
const TEST_HASH_ROUNDS =
    12;

const INVALID_CREDENTIALS =
    "Credenciales inválidas";

const ALREADY_REGISTERED =
    "El correo ya está registrado";

const trackedUserIds = [];

let bcryptCompareCalls = 0;

let originalCompare = null;

function trackUser(userId) {

    trackedUserIds.push(
        Number(userId)
    );

}

/**
 * Crea un usuario cuyo password_hash es un bcrypt REAL.
 *
 * createTestUser deja "test-hash-not-a-real-credential", que
 * bcrypt no puede verificar: con ese hash, compare falla por
 * formato en vez de hacer el trabajo caro, y la comparacion de
 * tiempos no significaria nada.
 */
async function createUserWithRealHash() {

    const user =
        await createTestUser();

    trackUser(user.id);

    const pool =
        getTestPool();

    const hash =
        await bcrypt.hash(
            KNOWN_PASSWORD,
            TEST_HASH_ROUNDS
        );

    await pool.query(
        `
        UPDATE users
        SET password_hash = $1
        WHERE id = $2
        `,
        [
            hash,
            user.id
        ]
    );

    return {
        ...user,
        passwordHash: hash
    };

}

/**
 * Correo que no esta en la base. El sufijo aleatorio evita
 * que exista por casualidad.
 */
function unusedEmail() {

    return `inexistente-${Date.now()}-` +
        `${Math.floor(
            Math.random() * 1e9
        )}@serverhub.test`;

}

/**
 * Instala un espia sobre bcrypt.compare que cuenta las
 * llamadas y deja pasar la peticion real.
 *
 * Funciona porque auth.service.js hace require("bcrypt") y
 * llama a bcrypt.compare como acceso de propiedad en el momento
 * de la llamada, no guardandola en una variable.
 */
function spyOnBcryptCompare() {

    /**
     * Restaura primero. Si se llamara dos veces sin
     * restaurar entre medias, la segunda capturaria como
     * original la funcion ya parcheada y se produciria una
     * recursion infinita.
     */
    restoreBcryptCompare();

    originalCompare =
        bcrypt.compare;

    bcrypt.compare =
        function (
            ...args
        ) {

            bcryptCompareCalls += 1;

            return originalCompare.apply(
                this,
                args
            );

        };

}

function restoreBcryptCompare() {

    if (
        originalCompare
    ) {

        bcrypt.compare =
            originalCompare;

        originalCompare = null;

    }

    bcryptCompareCalls = 0;

}

/**
 * Ejecuta login y espera su error. Devuelve el mensaje del
 * error en lugar de propagarlo.
 */
async function loginExpectingFailure(
    email,
    password
) {

    try {

        await login({
            email,
            password
        });

    } catch (error) {

        return error.message;

    }

    throw new Error(
        "login deberia haber fallado"
    );

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

});

beforeEach(() => {

    trackedUserIds.length = 0;

});

afterEach(async () => {

    restoreBcryptCompare();

    await cleanupTestData({
        userIds:
            [
                ...trackedUserIds
            ]
    });

});

after(async () => {

    restoreBcryptCompare();

    await closeTestPool();

});

test(
    "un correo inexistente y una contrasena incorrecta devuelven el mismo mensaje",
    async () => {

        const usuario =
            await createUserWithRealHash();

        const inexistente =
            await loginExpectingFailure(
                unusedEmail(),
                "cualquier-cosa"
            );

        const contrasenaMala =
            await loginExpectingFailure(
                usuario.email,
                "contrasena-que-no-es"
            );

        assert.equal(
            inexistente,
            INVALID_CREDENTIALS
        );

        assert.equal(
            contrasenaMala,
            INVALID_CREDENTIALS
        );

        /**
         * El requisito central: que un atacante no pueda
         * distinguir los dos casos leyendo la respuesta.
         */
        assert.equal(
            inexistente,
            contrasenaMala,
            "el mensaje no puede " +
            "distinguir los dos casos"
        );

    }
);

test(
    "bcrypt se ejecuta tambien cuando el correo no existe",
    async () => {

        const usuario =
            await createUserWithRealHash();

        spyOnBcryptCompare();

        await loginExpectingFailure(
            unusedEmail(),
            "cualquier-cosa"
        );

        assert.equal(
            bcryptCompareCalls,
            1,
            "un correo inexistente " +
            "tambien debe pasar por " +
            "bcrypt, o el tiempo de " +
            "respuesta lo delata"
        );

        spyOnBcryptCompare();

        await loginExpectingFailure(
            usuario.email,
            "contrasena-que-no-es"
        );

        assert.equal(
            bcryptCompareCalls,
            1,
            "una contrasena " +
            "incorrecta tambien debe " +
            "pasar por bcrypt"
        );

    }
);

test(
    "un login correcto ejecuta bcrypt una sola vez y devuelve token",
    async () => {

        const usuario =
            await createUserWithRealHash();

        spyOnBcryptCompare();

        const resultado =
            await login({
                email:
                    usuario.email,
                password:
                    KNOWN_PASSWORD
            });

        assert.equal(
            bcryptCompareCalls,
            1
        );

        assert.ok(
            resultado.token,
            "debe devolver token"
        );

        assert.equal(
            resultado.user.email,
            usuario.email
        );

        assert.equal(
            resultado.user.id,
            usuario.id
        );

        /**
         * La respuesta jamas debe incluir la contrasena ni su
         * hash, ni siquiera por accidente.
         */
        assert.equal(
            resultado.user.password_hash,
            undefined
        );

        assert.equal(
            resultado.user.passwordHash,
            undefined
        );

    }
);

test(
    "el camino inexistente no es notablemente mas rapido",
    async () => {

        /**
         * Comprobacion estadistica con margen ancho. El espia
         * de arriba ya demuestra que bcrypt se ejecuta en los
         * dos caminos; esta es la red por si alguien
         * reintrodujera un atajo que no pase por bcrypt.
         *
         * El umbral es 60%: holgado para no ser inestable, pero
         * un atajo que se saltara bcrypt (0 ms frente a ~70 ms)
         * lo suspenderia de sobra.
         */
        const usuario =
            await createUserWithRealHash();

        const correoInexistente =
            unusedEmail();

        /**
         * Una pasada de calentamiento para no medir el
         * sobrecoste de la primera llamada a bcrypt.
         */
        await loginExpectingFailure(
            correoInexistente,
            "calentamiento"
        );

        const MUESTRAS = 5;

        const medir = async (
            email
        ) => {

            const inicio =
                Date.now();

            await loginExpectingFailure(
                email,
                "cualquier-cosa"
            );

            return Date.now() - inicio;

        };

        let inexistenteTotal = 0;

        let existenteTotal = 0;

        for (
            let i = 0;
            i < MUESTRAS;
            i += 1
        ) {

            inexistenteTotal +=
                await medir(
                    correoInexistente
                );

            existenteTotal +=
                await medir(
                    usuario.email
                );

        }

        const medioInexistente =
            inexistenteTotal / MUESTRAS;

        const medioExistente =
            existenteTotal / MUESTRAS;

        assert.ok(
            medioInexistente >=
            medioExistente * 0.6,
            `el camino inexistente ` +
            `(${medioInexistente.toFixed(1)} ms) ` +
            `no puede ser tan rapido como ` +
            `el existente ` +
            `(${medioExistente.toFixed(1)} ms): ` +
            `eso revelaria que el correo ` +
            `no esta registrado`
        );

    }
);

test(
    "sin correo ni contrasena se siguen validando antes de tocar la base",
    async () => {

        const sinNada =
            await loginExpectingFailure(
                undefined,
                undefined
            );

        assert.equal(
            sinNada,
            "Correo y contraseña son obligatorios"
        );

        const soloCorreo =
            await loginExpectingFailure(
                "correo@serverhub.test",
                undefined
            );

        assert.equal(
            soloCorreo,
            "Correo y contraseña son obligatorios"
        );

    }
);

test(
    "el registro sigue avisando de que el correo ya existe",
    async () => {

        /**
         * Decision consciente, documentada en auth.service.js:
         * el registro si revela si un correo esta en uso. Sin
         * envio de correos, la alternativa dejaria al usuario
         * creyendo que su cuenta existe.
         *
         * Lo que se fija es que el mensaje NO cambie por
         * accidente y que el registro no cree nada.
         */
        const usuario =
            await createUserWithRealHash();

        let mensaje = null;

        try {

            await register({
                name:
                    "otro usuario",
                email:
                    usuario.email,
                password:
                    "otra-contrasena"
            });

        } catch (error) {

            mensaje = error.message;

        }

        assert.equal(
            mensaje,
            ALREADY_REGISTERED
        );

        const pool =
            getTestPool();

        const resultado =
            await pool.query(
                `
                SELECT COUNT(*)::int AS total
                FROM users
                WHERE email = $1
                `,
                [
                    usuario.email
                ]
            );

        assert.equal(
            resultado.rows[0].total,
            1,
            "no debe crearse un " +
            "usuario duplicado"
        );

    }
);

test(
    "el hash igualador tiene el mismo coste que una contrasena real",
    async () => {

        /**
         * Si el hash igualador costara menos que uno real, los
         * dos caminos no gastarian lo mismo y el timing
         * volveria a delatar que correos existen. Lee la
         * constante del servicio para no duplicarla aqui.
         */
        const fs =
            require("node:fs");

        const path =
            require("node:path");

        const fuente =
            fs.readFileSync(
                path.resolve(
                    __dirname,
                    "..",
                    "..",
                    "src",
                    "services",
                    "auth.service.js"
                ),
                "utf8"
            );

        const coincidencia =
            fuente.match(
                /\$2[aby]\$(\d{2})\$[A-Za-z0-9./]{53}/
            );

        assert.ok(
            coincidencia,
            "debe existir un hash " +
            "bcrypt en el servicio"
        );

        const coste =
            Number(
                coincidencia[1]
            );

        const hash =
            coincidencia[0];

        assert.equal(
            coste,
            TEST_HASH_ROUNDS,
            "el hash igualador debe " +
            "costar lo mismo que un " +
            "hash real de usuario"
        );

        /**
         * Y debe ser verificable, para que bcrypt.compare no
         * falle por formato en el camino inexistente.
         */
        assert.equal(
            bcrypt.getRounds(hash),
            TEST_HASH_ROUNDS
        );

    }
);

test(
    "el registro guarda la contrasena con el coste real",
    async () => {

        const email =
            unusedEmail();

        const creado =
            await register({
                name:
                    "usuario con coste",
                email,
                password:
                    KNOWN_PASSWORD
            });

        trackUser(creado.id);

        const pool =
            getTestPool();

        const fila =
            await pool.query(
                `
                SELECT password_hash
                FROM users
                WHERE id = $1
                `,
                [creado.id]
            );

        const hash =
            fila.rows[0].password_hash;

        assert.equal(
            bcrypt.getRounds(hash),
            TEST_HASH_ROUNDS,
            "una contrasena nueva debe " +
            "costar lo mismo que el hash " +
            "igualador"
        );

        assert.equal(
            await bcrypt.compare(
                KNOWN_PASSWORD,
                hash
            ),
            true
        );

    }
);

test(
    "el registro exige nombre, correo y contrasena antes de tocar la base",
    async () => {

        const casos = [
            {
                datos: {
                    email:
                        unusedEmail(),
                    password:
                        KNOWN_PASSWORD
                }
            },
            {
                datos: {
                    name:
                        "sin correo",
                    password:
                        KNOWN_PASSWORD
                }
            },
            {
                datos: {
                    name:
                        "sin contrasena",
                    email:
                        unusedEmail()
                }
            }
        ];

        const pool =
            getTestPool();

        for (
            const { datos } of casos
        ) {

            await assert.rejects(
                () => register(datos),
                /Todos los campos son obligatorios/
            );

        }

        const total =
            await pool.query(
                `
                SELECT COUNT(*)::int AS total
                FROM users
                WHERE email = ANY($1::text[])
                `,
                [
                    casos
                        .filter(
                            caso =>
                                caso.datos.email
                        )
                        .map(
                            caso =>
                                caso.datos.email
                        )
                ]
            );

        assert.equal(
            total.rows[0].total,
            0
        );

    }
);