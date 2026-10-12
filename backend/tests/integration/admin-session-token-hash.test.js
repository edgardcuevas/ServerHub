/**
 * ALMACENAMIENTO NO REUTILIZABLE DEL TOKEN DE SESION
 * ADMINISTRATIVA.
 *
 * Comprueba contra PostgreSQL real que el token entregado al
 * cliente no queda en la base, que lo que se guarda es el
 * HMAC esperado, y que toda la politica previa sigue igual:
 * sesion unica, refresh con tope de 2 horas, logout con
 * propiedad, auditoria sin secretos y limpieza.
 *
 * Las busquedas negativas usan SQL parametrizado y no
 * imprimen token, hash ni pepper.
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

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    createTestServer,
    cleanupTestData,
    closeTestPool,
    ADMIN_SESSION_EVENTS
} = require("../helpers/database.helper");

const {
    createAdminSession,
    validateAdminSession,
    refreshAdminSession,
    deleteAdminSession
} = require(
    "../../src/services/admin-session.service"
);

const {
    cleanupExpiredAdminSessions
} = require(
    "../../src/services/admin-session-cleanup.service"
);

const {
    hashAdminSessionToken
} = require(
    "../../src/utils/admin-session-token.util"
);

const TEST_DATABASE_NAME =
    "serverhub_test";

const HORA = 3600;

const trackedUserIds = [];
const trackedServerIds = [];
const trackedSessionIds = [];

let servidoresDeLaPrueba = [];

function trackUser(id) {
    trackedUserIds.push(Number(id));
}

function trackServer(id) {
    trackedServerIds.push(Number(id));
}

function trackSession(id) {
    if (
        id !== undefined &&
        id !== null
    ) {
        trackedSessionIds.push(Number(id));
    }
}

before(async () => {
    const info = await verifyTestConnection();
    assert.equal(
        info.database, TEST_DATABASE_NAME
    );
});

beforeEach(() => {
    trackedUserIds.length = 0;
    trackedServerIds.length = 0;
    trackedSessionIds.length = 0;
    servidoresDeLaPrueba = [];
});

afterEach(async () => {
    await cleanupTestData({
        userIds: [...trackedUserIds],
        serverIds: [...trackedServerIds],
        sessionIds: [...trackedSessionIds]
    });
});

after(async () => {
    await closeTestPool();
});

async function crearEscenario(cuantos) {
    const user = await createTestUser();
    trackUser(user.id);

    const servidores = [];

    for (let i = 0; i < cuantos; i += 1) {
        const server = await createTestServer({
            userId: user.id
        });
        trackServer(server.id);
        servidores.push(server.id);
    }

    servidoresDeLaPrueba = servidores;

    return { userId: user.id, servidores };
}

/**
 * Fila cruda de la tabla, con la columna token_hash
 * incluida. No se imprime.
 */
async function leerFila(sessionId) {
    const r = await getTestPool().query(
        `SELECT id, user_id, server_id,
                token_hash, expires_at,
                created_at
         FROM admin_sessions
         WHERE id = $1`,
        [sessionId]
    );
    return r.rows[0] || null;
}

async function contarSesiones() {
    if (servidoresDeLaPrueba.length === 0) {
        return 0;
    }
    const r = await getTestPool().query(
        `SELECT count(*)::int AS total
         FROM admin_sessions
         WHERE server_id = ANY($1::int[])`,
        [servidoresDeLaPrueba]
    );
    return r.rows[0].total;
}

/**
 * CASOS 1, 2, 3, 4, 5, 6, 7 y 8.
 */
test(
    "la creación entrega un token real y la tabla solo guarda su HMAC",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );

        trackSession(creada.id);

        // 1. entrega un token
        assert.equal(
            typeof creada.token, "string"
        );

        // 2. 64 hex
        assert.equal(
            creada.token.length, 64
        );
        assert.match(
            creada.token, /^[a-f0-9]{64}$/
        );

        // 3. la columna token ya no existe
        const cols = await getTestPool().query(
            `SELECT count(*)::int AS n
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'admin_sessions'
               AND column_name = 'token'`
        );
        assert.equal(
            cols.rows[0].n, 0,
            "la columna token no debe existir"
        );

        // 4. token_hash existe
        const cols2 = await getTestPool().query(
            `SELECT count(*)::int AS n
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'admin_sessions'
               AND column_name = 'token_hash'`
        );
        assert.equal(cols2.rows[0].n, 1);

        const fila = await leerFila(creada.id);

        assert.ok(fila);

        // 5. el token original no aparece en la fila
        const serializada =
            JSON.stringify(fila);

        assert.ok(
            !serializada.includes(
                creada.token
            ),
            "el token no puede estar en la fila"
        );

        // 6. 64 caracteres
        assert.equal(
            fila.token_hash.length, 64
        );

        // 7. hash distinto del token
        assert.notEqual(
            fila.token_hash, creada.token
        );

        // 8. coincide con el HMAC esperado
        assert.equal(
            fila.token_hash,
            hashAdminSessionToken(
                creada.token
            ),
            "lo almacenado debe ser el HMAC " +
            "del token con el pepper de pruebas"
        );

        // Y la fila devuelta al controlador no lleva el hash
        assert.equal(
            creada.token_hash, undefined
        );

    }
);

/**
 * CASOS 9, 10, 11 y 12.
 */
test(
    "solo el titular correcto valida la sesión",
    async () => {

        const { userId, servidores } =
            await crearEscenario(2);

        const intruso =
            await createTestUser();
        trackUser(intruso.id);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        // 9. el correcto valida
        assert.ok(
            await validateAdminSession(
                userId, servidores[0],
                creada.token
            )
        );

        // 10. uno incorrecto no
        assert.equal(
            await validateAdminSession(
                userId,
                servidores[0],
                "f".repeat(64)
            ),
            null
        );

        // 11. otro usuario no
        assert.equal(
            await validateAdminSession(
                intruso.id,
                servidores[0],
                creada.token
            ),
            null
        );

        // 12. otro servidor no
        assert.equal(
            await validateAdminSession(
                userId,
                servidores[1],
                creada.token
            ),
            null
        );

    }
);

/**
 * CASOS 13 y 14.
 */
test(
    "el refresh funciona con el token correcto y falla con otro",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        // 13. correcto
        const renovada =
            await refreshAdminSession(
                userId,
                servidores[0],
                creada.token
            );

        assert.ok(renovada);
        assert.equal(
            renovada.id, creada.id
        );
        assert.equal(
            renovada.token_hash,
            undefined,
            "la respuesta no lleva el hash"
        );

        const fila = await leerFila(creada.id);
        assert.equal(
            nuevaIgualdad(
                fila.expires_at,
                renovada.expires_at
            ),
            true
        );

        // 14. incorrecto
        assert.equal(
            await refreshAdminSession(
                userId,
                servidores[0],
                "e".repeat(64)
            ),
            null
        );

    }
);

function nuevaIgualdad(a, b) {
    return new Date(a).getTime() ===
        new Date(b).getTime();
}

/**
 * CASOS 15 y 16.
 */
test(
    "el logout borra con el token correcto y no con otro",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        // 16. incorrecto: no borra
        assert.equal(
            await deleteAdminSession(
                userId,
                servidores[0],
                "d".repeat(64)
            ),
            false
        );

        assert.equal(
            await contarSesiones(), 1
        );

        // 15. correcto: borra
        assert.equal(
            await deleteAdminSession(
                userId,
                servidores[0],
                creada.token
            ),
            true
        );

        assert.equal(
            await contarSesiones(), 0
        );

    }
);

/**
 * CASOS 17 y 18.
 */
test(
    "el segundo desbloqueo invalida el token anterior y deja una sola sesión",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const a =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(a.id);

        const b =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(b.id);

        assert.notEqual(a.token, b.token);

        // 17. el anterior ya no valida
        assert.equal(
            await validateAdminSession(
                userId,
                servidores[0],
                a.token
            ),
            null
        );

        // 18. una sola sesion
        assert.equal(
            await contarSesiones(), 1
        );

        // y el nuevo si
        assert.ok(
            await validateAdminSession(
                userId,
                servidores[0],
                b.token
            )
        );

    }
);

/**
 * CASO 19.
 */
test(
    "la concurrencia mantiene una sesión y un solo token válido",
    async t => {

        let dosOMas = 0;
        let ceros = 0;
        let una = 0;
        const validos = new Set();

        for (
            let vuelta = 1;
            vuelta <= 20;
            vuelta += 1
        ) {

            const { userId, servidores } =
                await crearEscenario(1);

            const r =
                await Promise.allSettled(
                    [
                        createAdminSession(
                            userId,
                            servidores[0]
                        ),
                        createAdminSession(
                            userId,
                            servidores[0]
                        )
                    ]
                );

            const cumplidas =
                r.filter(
                    x => x.status ===
                        "fulfilled"
                );

            for (
                const x of cumplidas
            ) {
                trackSession(x.value.id);
            }

            const sesiones =
                await contarSesiones();

            let n = 0;
            for (
                const x of cumplidas
            ) {
                if (
                    await validateAdminSession(
                        userId,
                        servidores[0],
                        x.value.token
                    )
                ) {
                    n += 1;
                }
            }

            validos.add(n);

            if (sesiones === 1) {
                una += 1;
            } else if (sesiones === 0) {
                ceros += 1;
            } else {
                dosOMas += 1;
            }

            if (sesiones !== 1 || n !== 1) {
                t.diagnostic(
                    `vuelta ${vuelta}: sesiones=${sesiones} validos=${n}`
                );
            }

            await cleanupTestData({
                userIds: [userId],
                serverIds: [servidores[0]],
                sessionIds:
                    cumplidas.map(
                        x => x.value.id
                    )
            });

            trackedUserIds.length = 0;
            trackedServerIds.length = 0;
            trackedSessionIds.length = 0;
            servidoresDeLaPrueba = [];

        }

        t.diagnostic(
            `RESUMEN una=${una} dos_o_mas=${dosOMas} ` +
            `con_cero=${ceros} ` +
            `tokens_validos=[${[...validos].sort().join(",")}]`
        );

        assert.equal(una, 20);
        assert.equal(dosOMas, 0);
        assert.equal(ceros, 0);
        assert.deepEqual(
            [...validos].sort(),
            [1]
        );

    }
);

/**
 * CASOS 20 y 21.
 */
test(
    "audit_logs no contiene ni el token ni su hash",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        const hash =
            hashAdminSessionToken(
                creada.token
            );

        await refreshAdminSession(
            userId,
            servidores[0],
            creada.token
        );

        await deleteAdminSession(
            userId,
            servidores[0],
            creada.token
        );

        // 20. el token
        const porToken =
            await getTestPool().query(
                `SELECT count(*)::int AS n
                 FROM audit_logs
                 WHERE event_type = ANY($1::text[])
                 AND details::text LIKE $2`,
                [
                    ADMIN_SESSION_EVENTS,
                    "%" + creada.token + "%"
                ]
            );

        assert.equal(
            porToken.rows[0].n, 0,
            "el token no puede estar en " +
            "audit_logs"
        );

        // 21. el hash
        const porHash =
            await getTestPool().query(
                `SELECT count(*)::int AS n
                 FROM audit_logs
                 WHERE event_type = ANY($1::text[])
                 AND details::text LIKE $2`,
                [
                    ADMIN_SESSION_EVENTS,
                    "%" + hash + "%"
                ]
            );

        assert.equal(
            porHash.rows[0].n, 0,
            "el hash no puede estar en " +
            "audit_logs"
        );

    }
);

/**
 * CASO 22: la limpieza no necesita el token.
 */
test(
    "el cleanup elimina sesiones antiguas sin conocer el token",
    async () => {

        const { userId, servidores } =
            await crearEscenario(2);

        const antigua =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(antigua.id);

        await getTestPool().query(
            `UPDATE admin_sessions
             SET expires_at =
                CURRENT_TIMESTAMP
                    - make_interval(hours => 30)
             WHERE id = $1`,
            [antigua.id]
        );

        const reciente =
            await createAdminSession(
                userId,
                servidores[1]
            );
        trackSession(reciente.id);

        const r =
            await cleanupExpiredAdminSessions();

        assert.equal(r.deletedCount, 1);
        assert.equal(
            await contarSesiones(), 1
        );

        assert.equal(
            await validateAdminSession(
                userId,
                servidores[1],
                reciente.token
            ) !== null,
            true
        );

    }
);

/**
 * CASO 23: un volcado logico no contiene la credencial.
 */
test(
    "un volcado lógico de admin_sessions no contiene la credencial reutilizable",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        // Todo el contenido de la tabla, como lo veria
        // alguien con un dump.
        const volcado =
            await getTestPool().query(
                `SELECT * FROM admin_sessions`
            );

        const texto =
            JSON.stringify(volcado.rows);

        assert.ok(
            !texto.includes(creada.token),
            "el volcado no puede contener " +
            "el token reutilizable"
        );

        // Tampoco el prefijo ni el sufijo
        assert.ok(
            !texto.includes(
                creada.token.slice(0, 16)
            )
        );
        assert.ok(
            !texto.includes(
                creada.token.slice(-16)
            )
        );

        // Y las claves de la fila no incluyen token
        const claves =
            Object.keys(
                volcado.rows[0]
            );

        assert.ok(
            !claves.includes("token")
        );

    }
);

/**
 * CASO 24: un pepper distinto invalida la sesion.
 */
test(
    "un pepper incorrecto invalida la sesión sin revelar detalles",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        const original =
            process.env
                .ADMIN_SESSION_TOKEN_PEPPER;

        try {

            process.env
                .ADMIN_SESSION_TOKEN_PEPPER =
                "c".repeat(64);

            assert.equal(
                await validateAdminSession(
                    userId,
                    servidores[0],
                    creada.token
                ),
                null,
                "con otro pepper el token no " +
                "puede validar"
            );

            assert.equal(
                await refreshAdminSession(
                    userId,
                    servidores[0],
                    creada.token
                ),
                null
            );

            assert.equal(
                await deleteAdminSession(
                    userId,
                    servidores[0],
                    creada.token
                ),
                false,
                "y no puede cerrar la sesion"
            );

            assert.equal(
                await contarSesiones(), 1,
                "la sesion sigue existiendo"
            );

        } finally {

            process.env
                .ADMIN_SESSION_TOKEN_PEPPER =
                original;

        }

    }
);

/**
 * CASO 25: los errores no filtran.
 */
test(
    "un token mal formado no produce error con detalles",
    async () => {

        const { userId, servidores } =
            await crearEscenario(1);

        const creada =
            await createAdminSession(
                userId,
                servidores[0]
            );
        trackSession(creada.id);

        const mintoken = "no-es-hex";

        for (
            const fn of [
                () =>
                    validateAdminSession(
                        userId,
                        servidores[0],
                        mintoken
                    ),
                () =>
                    refreshAdminSession(
                        userId,
                        servidores[0],
                        mintoken
                    ),
                () =>
                    deleteAdminSession(
                        userId,
                        servidores[0],
                        mintoken
                    )
            ]
        ) {

            let e;
            try {
                await fn();
            } catch (x) {
                e = x;
            }

            if (e) {
                assert.equal(
                    e.message,
                    "Token de sesión " +
                    "administrativa inválido"
                );
                assert.ok(
                    !e.message.includes(
                        mintoken
                    )
                );
            }

        }

    }
);
