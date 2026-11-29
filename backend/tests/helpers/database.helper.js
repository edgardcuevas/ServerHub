/**
 * Infraestructura segura de pruebas de integracion.
 *
 * Responsabilidades:
 * - Resolver la configuracion de la base de pruebas desde
 *   DATABASE_URL_TEST, jamas desde DATABASE_URL.
 * - Rechazar la ejecucion si la base no es demostrablemente
 *   una base exclusiva de pruebas.
 * - Inyectar la configuracion en el Pool singleton de
 *   ../../src/config/db antes de que este se construya.
 * - Verificar en runtime que la conexion real apunta a la
 *   base de pruebas.
 * - Ofrecer fixtures y limpieza limitada a los IDs creados
 *   por cada prueba.
 *
 * NO se usan variables PGHOST, PGPORT, PGDATABASE, PGUSER
 * ni PGPASSWORD de forma deliberada: la politica exige que
 * la base de pruebas se declare unicamente en
 * DATABASE_URL_TEST.
 *
 * RESTRICCION DE ORDEN DE REQUIRE:
 * este archivo debe ser el primer require del archivo de
 * prueba, antes de requerir el servicio a probar.
 */

const path = require("path");

const crypto =
    require("crypto");

/**
 * ../../src/config/env invoca dotenv sin quiet, y se carga
 * en cuanto se requiere ../../src/config/db. Como el servicio
 * a probar requiere ese modulo en su primera linea, esta
 * variable debe fijarse al cargar el helper, antes de
 * cualquier require de codigo productivo.
 */
process.env.DOTENV_CONFIG_QUIET =
    "true";

/**
 * Pepper de pruebas: fijo, no secreto y distinto de
 * JWT_SECRET. Se fija antes de cualquier require de codigo
 * productivo para que las pruebas nunca lean el pepper real
 * de .env. 64 hex cumple la politica de longitud.
 */
process.env.ADMIN_SESSION_TOKEN_PEPPER =
    "9f86d081884c7d659a2feaa0c55ad015" +
    "a3bf4f1b2b0b822cd15d6c15b0f00a08";

/**
 * Pepper propio de los refresh tokens. Debe ser distinto
 * del de sesion administrativa y de JWT_SECRET.
 */
process.env.REFRESH_TOKEN_PEPPER =
    "2c7e4a9f1b6d8035af27c9e4b1d08a63" +
    "5e2b7f9a1c4d8e306b5a7c9e2f1d4a60";

require("dotenv").config({
    path: path.resolve(
        __dirname,
        "..",
        "..",
        ".env"
    ),
    quiet: true
});

const REQUIRED_TEST_INDICATORS = [
    "test",
    "testing"
];

const PRODUCTION_MARKERS = [
    "prod",
    "postgres"
];

const TEST_SUFFIX_PATTERN =
    /[_-]?test(ing)?$/;

const SUPPORTED_PROTOCOLS = [
    "postgres:",
    "postgresql:"
];

/**
 * Eventos de auditoria que_cleanupTestData puede eliminar.
 * Todos ellos incluyen serverId en details, que es lo que
 * acota el borrado a los servidores de la prueba.
 *
 * AGENT_REGISTERED lo emite agent.service.registerAgent y
 * debe estar incluido: si falta, cada prueba de registro de
 * agente deja una fila huerfana en audit_logs, que no tiene
 * clave foranea ni se limpia en cascada.
 */
const REGISTRATION_KEY_EVENTS = [
    "REGISTRATION_KEY_CREATED",
    "REGISTRATION_KEY_USED",
    "AGENT_REGISTERED"
];

/**
 * Eventos que emite server.service al crear y borrar un
 * servidor. Llevan serverId y userId en details, pero no
 * tienen clave foranea: si la limpieza no los borra, cada
 * prueba de servidores deja filas huerfanas en audit_logs.
 */
const SERVER_LIFECYCLE_EVENTS = [
    "SERVER_CREATED",
    "SERVER_DELETED"
];

/**
 * Eventos de preparacion. Llevan serverId en details y no tienen
 * FK, asi que se borran por servidor junto a los del ciclo de vida.
 */
const PREPARATION_EVENTS = [
    "PREPARATION_STARTED",
    "PREPARATION_RETRIED",
    "PREPARATION_STEP_FINISHED",
    "PREPARATION_STEP_TIMEOUT",
    "PREPARATION_FINISHED"
];

/**
 * Evento que se identifica por agentId. agent.service
 * .refreshToken lo emite con details { agentId, expiresAt }
 * y sin serverId, de modo que la limpieza por servidor no
 * lo alcanza y necesita su propio borrado acotado.
 */
const AGENT_TOKEN_REFRESHED_EVENT =
    "AGENT_TOKEN_REFRESHED";

/**
 * Eventos de sesion administrativa que emite
 * admin-session.service.
 *
 * Los tres llevan userId y serverId en details, y ademas
 * adminSessionId. La limpieza se acota por esos campos,
 * nunca por event_type en global: un DELETE sin filtro
 * borraria las auditorias de pruebas que se ejecutan en
 * paralelo, porque audit_logs no tiene clave foranea ni se
 * limpia en cascada con el servidor.
 *
 * Los tres eventos comparten el adminSessionId de la fila
 * real de admin_sessions, asi que se pueden acotar juntos.
 *
 * Un id de sesion puede no estar en sessionIds si la prueba
 * no lo conservo, por ejemplo cuando el cierre ya borro la
 * fila. Por eso la limpieza tambien acepta userId y
 * serverId, que siempre estan disponibles.
 */
const ADMIN_SESSION_EVENTS = [
    "ADMIN_SESSION_CREATED",
    "ADMIN_SESSION_REFRESHED",
    "ADMIN_SESSION_CLOSED"
];

/**
 * Propiedades que jamas deben aparecer en details de un
 * evento de sesion administrativa. Las usan las pruebas de
 * busqueda negativa de secretos como predicado SQL.
 */
const FORBIDDEN_AUDIT_KEYS = [
    "token",
    "adminSessionToken",
    "password",
    "adminPassword",
    "authorization",
    "headers",
    "body",
    "tokenPrefix",
    "tokenSuffix",
    "tokenHash",
    "tokenFingerprint"
];

const SAFE_ERROR_MESSAGE =
    "Las pruebas de integración requieren una base de datos exclusiva configurada en DATABASE_URL_TEST";

const TEST_APPLICATION_NAME =
    "serverhub-integration-test";

/**
 * Solo informacion no sensible.
 * Nunca incluye usuario, contrasena ni la URL completa.
 */
function getSafeConfigurationSummary() {

    return {
        host: process.env.DB_HOST || null,
        port: process.env.DB_PORT || null,
        database: process.env.DB_NAME || null
    };

}

function readTestDatabaseUrl() {

    const raw =
        process.env.DATABASE_URL_TEST;

    if (
        typeof raw !== "string"
        || raw.trim() === ""
    ) {
        throw new Error(
            SAFE_ERROR_MESSAGE
        );
    }

    return raw.trim();

}

function parseTestDatabaseUrl(raw) {

    let parsed;

    try {

        parsed =
            new URL(
                raw
            );

    } catch (error) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    const protocol =
        parsed.protocol;

    if (
        !SUPPORTED_PROTOCOLS.includes(
            protocol
        )
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    const database =
        decodeURIComponent(
            parsed.pathname.replace(
                /^\//,
                ""
            )
        );

    const host =
        decodeURIComponent(
            parsed.hostname
        );

    if (
        host === ""
        || database === ""
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    const user =
        decodeURIComponent(
            parsed.username
        );

    const password =
        decodeURIComponent(
            parsed.password
        );

    if (
        user === ""
        || password === ""
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    return {
        protocol,
        host,
        port:
            parsed.port === ""
                ? "5432"
                : parsed.port,
        database,
        user,
        password
    };

}

function assertDatabaseNameIsSafe(
    database
) {

    const name =
        database
            .trim()
            .toLowerCase();

    if (
        name === ""
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    const developmentDatabaseName =
        (
            process.env.DB_NAME || ""
        )
            .trim()
            .toLowerCase();

    const developmentUrlDatabaseName =
        getDatabaseNameFromUrl(
            process.env.DATABASE_URL
        );

    const forbiddenNames = [
        developmentDatabaseName,
        developmentUrlDatabaseName
    ].filter(
        value =>
            typeof value === "string"
            && value !== ""
    );

    const matchesForbiddenName =
        forbiddenNames.some(
            forbidden =>
                forbidden.toLowerCase()
                === name
        );

    if (
        matchesForbiddenName
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    const hasTestIndicator =
        REQUIRED_TEST_INDICATORS.some(
            indicator =>
                name.includes(
                    indicator
                )
        );

    if (
        !hasTestIndicator
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    const hasProductionMarker =
        PRODUCTION_MARKERS.some(
            marker =>
                name.includes(
                    marker
                )
        );

    const endsWithTestToken =
        TEST_SUFFIX_PATTERN.test(
            name
        );

    if (
        hasProductionMarker
        && !endsWithTestToken
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

}

function getDatabaseNameFromUrl(raw) {

    if (
        typeof raw !== "string"
        || raw.trim() === ""
    ) {
        return null;
    }

    try {

        const parsed =
            new URL(
                raw.trim()
            );

        return decodeURIComponent(
            parsed.pathname.replace(
                /^\//,
                ""
            )
        );

    } catch (error) {

        return null;

    }

}

function configureEnvironment(
    testDatabase
) {

    process.env.DB_HOST =
        testDatabase.host;

    process.env.DB_PORT =
        testDatabase.port;

    process.env.DB_NAME =
        testDatabase.database;

    process.env.DB_USER =
        testDatabase.user;

    process.env.DB_PASSWORD =
        testDatabase.password;

    /**
     * node-postgres lee PGAPPNAME, de modo que las
     * conexiones de prueba quedan identificables en
     * pg_stat_activity.
     */
    process.env.PGAPPNAME =
        TEST_APPLICATION_NAME;

}

let resolvedDatabaseName = null;

let resolvedPool = null;

/**
 * Guardas ejecutadas al cargar este modulo.
 * Si algo falla, el archivo de prueba se detiene antes
 * de abrir cualquier conexion y antes de cualquier SQL.
 */
function resolveTestDatabase() {

    const raw =
        readTestDatabaseUrl();

    const parsed =
        parseTestDatabaseUrl(
            raw
        );

    assertDatabaseNameIsSafe(
        parsed.database
    );

    resolvedDatabaseName =
        parsed.database;

    configureEnvironment(
        parsed
    );

    return parsed;

}

resolveTestDatabase();

function getExpectedDatabaseName() {

    if (
        resolvedDatabaseName === null
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    return resolvedDatabaseName;

}

async function assertConnectedToTestDatabase(
    pool
) {

    const expected =
        getExpectedDatabaseName()
            .toLowerCase();

    const result =
        await pool.query(
            "SELECT current_database() AS database"
        );

    const current =
        String(
            result.rows[0].database
        ).toLowerCase();

    if (
        current !== expected
    ) {

        throw new Error(
            SAFE_ERROR_MESSAGE
        );

    }

    return result.rows[0].database;

}

/**
 * El Pool se carga de forma perezosa para garantizar que
 * la configuracion de la base de pruebas este inyectada
 * antes de que ../../src/config/db lo construya.
 * Es la misma instancia que usa el servicio a probar.
 */
function getTestPool() {

    if (
        resolvedPool === null
    ) {

        resolvedPool =
            require(
                "../../src/config/db"
            );

    }

    return resolvedPool;

}

async function verifyTestConnection() {

    const pool =
        getTestPool();

    await assertConnectedToTestDatabase(
        pool
    );

    const version =
        await pool.query(
            "SHOW server_version"
        );

    return {
        database:
            getExpectedDatabaseName(),
        serverVersion:
            version.rows[0].server_version
    };

}

async function createTestUser(
    options = {}
) {

    const pool =
        getTestPool();

    await assertConnectedToTestDatabase(
        pool
    );

    const uniqueSuffix =
        crypto
            .randomUUID()
            .replace(
                /-/g,
                ""
            );

    const name =
        options.name
        || `test-user-${uniqueSuffix}`;

    const email =
        options.email
        || `test-${uniqueSuffix}@serverhub.test`;

    const result =
        await pool.query(
            `
            INSERT INTO users
            (
                name,
                email,
                password_hash
            )
            VALUES ($1, $2, $3)
            RETURNING id, name, email
            `,
            [
                name,
                email,
                "test-hash-not-a-real-credential"
            ]
        );

    return result.rows[0];

}

async function createTestServer(
    options = {}
) {

    const pool =
        getTestPool();

    await assertConnectedToTestDatabase(
        pool
    );

    if (
        !options.userId
    ) {

        throw new Error(
            "createTestServer requiere userId"
        );

    }

    const uniqueSuffix =
        crypto
            .randomUUID()
            .replace(
                /-/g,
                ""
            );

    const name =
        options.name
        || `test-server-${uniqueSuffix}`;

    const result =
        await pool.query(
            `
            INSERT INTO servers
            (
                user_id,
                name,
                description
            )
            VALUES ($1, $2, $3)
            RETURNING id, user_id, name
            `,
            [
                options.userId,
                name,
                "servidor creado por pruebas de integracion"
            ]
        );

    return result.rows[0];

}

async function createTestAgent(
    options = {}
) {

    const pool =
        getTestPool();

    await assertConnectedToTestDatabase(
        pool
    );

    if (
        !options.serverId
    ) {

        throw new Error(
            "createTestAgent requiere serverId"
        );

    }

    const uniqueSuffix =
        crypto
            .randomUUID()
            .replace(
                /-/g,
                ""
            );

    const result =
        await pool.query(
            `
            INSERT INTO agents
            (
                server_id,
                agent_token,
                agent_secret,
                token_expires_at,
                version
            )
            VALUES ($1, $2, $3, $4, $5)
            RETURNING
                id,
                server_id,
                agent_token,
                agent_secret,
                token_expires_at
            `,
            [
                options.serverId,
                `agt_test_${uniqueSuffix}`,
                `secret_test_${uniqueSuffix}`,
                options.tokenExpiresAt || null,
                "0.0.0-test"
            ]
        );

    return result.rows[0];

}

function normalizeIdList(ids) {

    if (
        !Array.isArray(ids)
    ) {
        return [];
    }

    return ids
        .filter(
            value =>
                Number.isInteger(value)
        )
        .map(
            value => Number(value)
        );

}

/**
 * Limpieza limitada a los IDs creados por la prueba.
 * Nunca ejecuta TRUNCATE, ni DELETE sin filtro, ni DROP.
 * Revalida la base real antes de cualquier escritura.
 */
async function cleanupTestData(
    options = {}
) {

    const userIds =
        normalizeIdList(
            options.userIds
        );

    const serverIds =
        normalizeIdList(
            options.serverIds
        );

    const agentIds =
        normalizeIdList(
            options.agentIds
        );

    const sessionIds =
        normalizeIdList(
            options.sessionIds
        );

    if (
        userIds.length === 0
        && serverIds.length === 0
        && agentIds.length === 0
        && sessionIds.length === 0
    ) {
        return;
    }

    const pool =
        getTestPool();

    await assertConnectedToTestDatabase(
        pool
    );

    const client =
        await pool.connect();

    try {

        await client.query(
            "BEGIN"
        );

        /**
         * admin_sessions tiene FK a servers y a users con
         * ON DELETE CASCADE, asi que las sesiones tambien
         * desaparecen al borrar el servidor o el usuario.
         * Se borran de forma explicita y antes que ambos,
         * para que la limpieza no dependa del cascada y
         * siga siendo acotada a las sesiones creadas por la
         * prueba.
         */
        if (
            sessionIds.length > 0
        ) {

            await client.query(
                `
                DELETE FROM admin_sessions
                WHERE id = ANY($1::int[])
                `,
                [sessionIds]
            );

        }

        /**
         * AGENT_TOKEN_REFRESHED se identifica por agentId
         * y no lleva serverId en sus detalles, asi que la
         * limpieza por servidor no lo alcanzaria. Se borra
         * acotado a los agentId de la prueba, nunca por
         * event_type en global.
         */
        if (
            agentIds.length > 0
        ) {

            await client.query(
                `
                DELETE FROM audit_logs
                WHERE event_type = $1
                AND details->>'agentId' = ANY($2::text[])
                `,
                [
                    AGENT_TOKEN_REFRESHED_EVENT,
                    agentIds.map(
                        value =>
                            String(value)
                    )
                ]
            );

        }

        /**
         * Auditoria de sesion administrativa.
         *
         * Se acota por adminSessionId cuando se conocen los
         * ids, y por userId + serverId cuando no. Nunca se
         * borra por event_type en global, para no tocar las
         * auditorias de pruebas paralelas.
         */
        if (
            sessionIds.length > 0
        ) {

            await client.query(
                `
                DELETE FROM audit_logs
                WHERE event_type = ANY($1::text[])
                AND details->>'adminSessionId'
                    = ANY($2::text[])
                `,
                [
                    ADMIN_SESSION_EVENTS,
                    sessionIds.map(
                        value =>
                            String(value)
                    )
                ]
            );

        }

        if (
            userIds.length > 0
            && serverIds.length > 0
        ) {

            await client.query(
                `
                DELETE FROM audit_logs
                WHERE event_type = ANY($1::text[])
                AND details->>'userId'
                    = ANY($2::text[])
                AND details->>'serverId'
                    = ANY($3::text[])
                `,
                [
                    ADMIN_SESSION_EVENTS,
                    userIds.map(
                        value =>
                            String(value)
                    ),
                    serverIds.map(
                        value =>
                            String(value)
                    )
                ]
            );

        }

        if (
            serverIds.length > 0
        ) {

            await client.query(
                `
                DELETE FROM audit_logs
                WHERE event_type = ANY($1::text[])
                AND details->>'serverId' = ANY($2::text[])
                `,
                [
                    SERVER_LIFECYCLE_EVENTS,
                    serverIds.map(
                        value =>
                            String(value)
                    )
                ]
            );

            await client.query(
                `
                DELETE FROM audit_logs
                WHERE event_type = ANY($1::text[])
                AND details->>'serverId' = ANY($2::text[])
                `,
                [
                    REGISTRATION_KEY_EVENTS,
                    serverIds.map(
                        value =>
                            String(value)
                    )
                ]
            );

            await client.query(
                `
                DELETE FROM audit_logs
                WHERE event_type = ANY($1::text[])
                AND details->>'serverId' = ANY($2::text[])
                `,
                [
                    PREPARATION_EVENTS,
                    serverIds.map(
                        value =>
                            String(value)
                    )
                ]
            );

            await client.query(
                `
                DELETE FROM agents
                WHERE server_id = ANY($1::int[])
                `,
                [serverIds]
            );

            await client.query(
                `
                DELETE FROM registration_keys
                WHERE server_id = ANY($1::int[])
                OR user_id = ANY($2::int[])
                `,
                [
                    serverIds,
                    userIds
                ]
            );

            await client.query(
                `
                DELETE FROM servers
                WHERE id = ANY($1::int[])
                `,
                [serverIds]
            );

        }

        if (
            userIds.length > 0
        ) {

            await client.query(
                `
                DELETE FROM registration_keys
                WHERE user_id = ANY($1::int[])
                `,
                [userIds]
            );

            await client.query(
                `
                DELETE FROM servers
                WHERE user_id = ANY($1::int[])
                `,
                [userIds]
            );

            await client.query(
                `
                DELETE FROM users
                WHERE id = ANY($1::int[])
                `,
                [userIds]
            );

        }

        await client.query(
            "COMMIT"
        );

    } catch (error) {

        await client.query(
            "ROLLBACK"
        );

        throw error;

    } finally {

        client.release();

    }

}

async function closeTestPool() {

    if (
        resolvedPool === null
    ) {
        return;
    }

    const pool =
        resolvedPool;

    resolvedPool =
        null;

    await pool.end();

}

/**
 * Clave de bloqueo consultivo que serializa las pruebas
 * que ejecutan una limpieza GLOBAL de admin_sessions.
 *
 * cleanupExpiredAdminSessions borra por politica, sin
 * filtro por usuario ni por servidor. Es lo correcto en
 * produccion, pero significa que node --test, que ejecuta
 * los archivos de integracion en paralelo y en procesos
 * separados, puede tener dos limpiezas globales a la vez:
 * la de un archivo borra las filas envejecidas que otro
 * acaba de preparar, y los conteos dejan de ser atribuibles
 * a un solo archivo.
 *
 * Un bloqueo consultivo de PostgreSQL serializa esas
 * pruebas sin tocar codigo productivo. Se usa
 * pg_advisory_lock, que es de sesion: se toma y se suelta
 * en la MISMA conexion, y no bloquea a nadie que no la
 * pida.
 *
 * La clave es un entero arbitrario y fijo. Lo unico que
 * importa es que todos los archivos que ejecuten una
 * limpieza global usen exactamente el mismo numero, y que
 * ningun otro uso de la base lo reutilice.
 */
const GLOBAL_CLEANUP_LOCK_KEY =
    918273645;

/**
 * Ejecuta una accion manteniendo el bloqueo de limpieza
 * global.
 *
 * La accion recibe un client dedicado. Puede usarlo para
 * sus propias consultas si lo necesita, y el bloqueo
 * sigue sujeto a ese mismo client durante toda la accion.
 *
 * Si la accion lanza, el bloqueo se suelta igualmente en el
 * finally y el error se propaga sin alterar. Un bloqueo
 * retenido por una excepcion dejaria las pruebas siguientes
 * esperando para siempre.
 */
async function withGlobalCleanupLock(
    accion
) {

    const pool =
        getTestPool();

    await assertConnectedToTestDatabase(
        pool
    );

    const client =
        await pool.connect();

    try {

        await client.query(
            "SELECT pg_advisory_lock($1)",
            [GLOBAL_CLEANUP_LOCK_KEY]
        );

        return await accion(client);

    } finally {

        await client.query(
            "SELECT pg_advisory_unlock($1)",
            [GLOBAL_CLEANUP_LOCK_KEY]
        ).catch(() => {});

        client.release();

    }

}

module.exports = {
    SAFE_ERROR_MESSAGE,
    ADMIN_SESSION_EVENTS,
    FORBIDDEN_AUDIT_KEYS,
    GLOBAL_CLEANUP_LOCK_KEY,
    withGlobalCleanupLock,
    getSafeConfigurationSummary,
    getExpectedDatabaseName,
    getTestPool,
    verifyTestConnection,
    createTestUser,
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
};
