/**
 * SERVICIO DE REFRESH TOKENS contra PostgreSQL real.
 *
 * Cubre emision, rotacion, deteccion de reutilizacion,
 * caducidad, aislamiento entre usuarios y revocacion.
 * Las filas se limpian al final borrando los usuarios de
 * prueba: refresh_tokens tiene ON DELETE CASCADE.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    cleanupTestData
} = require("../helpers/database.helper");

const {
    issueRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken
} = require(
    "../../src/services/refresh-token.service"
);

const MENSAJE_INVALIDO =
    "Refresh token inválido";

const usuariosCreados = [];

async function nuevoUsuario() {

    const user =
        await createTestUser();

    usuariosCreados.push(user.id);

    return user;

}

async function filasDeFamilia(familyId) {

    const result =
        await getTestPool().query(
            `
            SELECT id,
                   token_hash,
                   revoked_at,
                   replaced_by,
                   expires_at
            FROM refresh_tokens
            WHERE family_id = $1
            ORDER BY id
            `,
            [familyId]
        );

    return result.rows;

}

before(async () => {

    await verifyTestConnection();

});

after(async () => {

    await cleanupTestData({
        userIds: usuariosCreados
    });

});

test(
    "emite un token y guarda solo su hash",
    async () => {

        const user =
            await nuevoUsuario();

        const emitido =
            await issueRefreshToken(user.id);

        assert.match(
            emitido.token,
            /^[a-f0-9]{64}$/
        );

        assert.match(
            emitido.familyId,
            /^[0-9a-f-]{36}$/
        );

        const filas =
            await filasDeFamilia(
                emitido.familyId
            );

        assert.equal(filas.length, 1);

        assert.equal(
            filas[0].token_hash,
            filas[0].token_hash.trim()
        );

        assert.notEqual(
            filas[0].token_hash,
            emitido.token
        );

        assert.equal(
            filas[0].revoked_at,
            null
        );

        const vidaDias =
            (
                new Date(emitido.expiresAt)
                    .getTime() -
                Date.now()
            ) / 86400000;

        assert.ok(
            vidaDias > 29 &&
            vidaDias <= 30,
            "la vida debe ser de 30 dias"
        );

    }
);

test(
    "rotar revoca el anterior y encadena la misma familia",
    async () => {

        const user =
            await nuevoUsuario();

        const primero =
            await issueRefreshToken(user.id);

        const segundo =
            await rotateRefreshToken(
                primero.token
            );

        assert.notEqual(
            primero.token,
            segundo.token
        );

        assert.equal(
            segundo.userId,
            user.id
        );

        assert.equal(
            segundo.familyId,
            primero.familyId
        );

        let filas =
            await filasDeFamilia(
                primero.familyId
            );

        assert.equal(filas.length, 2);

        assert.ok(filas[0].revoked_at);
        assert.equal(
            filas[0].replaced_by,
            filas[1].id
        );
        assert.equal(
            filas[1].revoked_at,
            null
        );

        const tercero =
            await rotateRefreshToken(
                segundo.token
            );

        filas =
            await filasDeFamilia(
                primero.familyId
            );

        assert.equal(filas.length, 3);
        assert.equal(
            filas[1].revoked_at !== null,
            true
        );
        assert.equal(
            filas[2].revoked_at,
            null
        );
        assert.equal(
            tercero.familyId,
            primero.familyId
        );

    }
);

test(
    "reutilizar un token ya rotado revoca toda la familia",
    async () => {

        const user =
            await nuevoUsuario();

        const primero =
            await issueRefreshToken(user.id);

        const segundo =
            await rotateRefreshToken(
                primero.token
            );

        await rotateRefreshToken(
            segundo.token
        );

        await assert.rejects(
            () =>
                rotateRefreshToken(
                    primero.token
                ),
            {
                message:
                    MENSAJE_INVALIDO,
                statusCode: 401
            }
        );

        const filas =
            await filasDeFamilia(
                primero.familyId
            );

        assert.equal(filas.length, 3);

        for (const fila of filas) {
            assert.ok(
                fila.revoked_at,
                "toda la familia debe quedar revocada"
            );
        }

    }
);

test(
    "un token caducado se rechaza sin emitir otro",
    async () => {

        const user =
            await nuevoUsuario();

        const emitido =
            await issueRefreshToken(user.id);

        await getTestPool().query(
            `
            UPDATE refresh_tokens
            SET expires_at =
                CURRENT_TIMESTAMP - interval '1 second'
            WHERE family_id = $1
            `,
            [emitido.familyId]
        );

        await assert.rejects(
            () =>
                rotateRefreshToken(
                    emitido.token
                ),
            {
                message:
                    MENSAJE_INVALIDO
            }
        );

        const filas =
            await filasDeFamilia(
                emitido.familyId
            );

        assert.equal(filas.length, 1);

    }
);

test(
    "un token no se puede usar en nombre de otro usuario",
    async () => {

        const userA =
            await nuevoUsuario();

        const userB =
            await nuevoUsuario();

        const deA =
            await issueRefreshToken(userA.id);

        await assert.rejects(
            () =>
                rotateRefreshToken(
                    deA.token,
                    {
                        userId: userB.id
                    }
                ),
            {
                message:
                    MENSAJE_INVALIDO
            }
        );

        let filas =
            await filasDeFamilia(
                deA.familyId
            );

        assert.equal(
            filas.length,
            1,
            "no debe rotar para otro usuario"
        );

        const rotado =
            await rotateRefreshToken(
                deA.token,
                {
                    userId: userA.id
                }
            );

        assert.equal(
            rotado.userId,
            userA.id
        );

        const deB =
            await issueRefreshToken(userB.id);

        const rotadoB =
            await rotateRefreshToken(
                deB.token
            );

        assert.equal(
            rotadoB.userId,
            userB.id
        );

    }
);

test(
    "revocar borra la fila y es idempotente",
    async () => {

        const user =
            await nuevoUsuario();

        const emitido =
            await issueRefreshToken(user.id);

        assert.equal(
            await revokeRefreshToken(
                emitido.token
            ),
            true
        );

        assert.equal(
            (
                await filasDeFamilia(
                    emitido.familyId
                )
            ).length,
            0
        );

        assert.equal(
            await revokeRefreshToken(
                emitido.token
            ),
            false
        );

        assert.equal(
            await revokeRefreshToken(
                "no-es-un-token"
            ),
            false
        );

    }
);

test(
    "un token desconocido o mal formado se rechaza",
    async () => {

        const user =
            await nuevoUsuario();

        await assert.rejects(
            () =>
                rotateRefreshToken(
                    "a".repeat(64)
                ),
            {
                message:
                    MENSAJE_INVALIDO,
                statusCode: 401
            }
        );

        await assert.rejects(
            () =>
                rotateRefreshToken("abc"),
            {
                message:
                    MENSAJE_INVALIDO
            }
        );

        const total =
            await getTestPool().query(
                `
                SELECT COUNT(*)::int AS total
                FROM refresh_tokens
                WHERE user_id = $1
                `,
                [user.id]
            );

        assert.equal(
            total.rows[0].total,
            0
        );

    }
);
