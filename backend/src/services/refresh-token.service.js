const crypto = require("crypto");

const pool = require("../config/db");

const {
    createTokenUtil
} = require("../utils/token.util");

const TOKEN_TTL_DAYS =
    30;

const INVALID_TOKEN_MESSAGE =
    "Refresh token inválido";

const {
    generateToken,
    hashToken
} = createTokenUtil({
    pepperEnvName:
        "REFRESH_TOKEN_PEPPER",
    invalidTokenMessage:
        INVALID_TOKEN_MESSAGE,
    invalidConfigMessage:
        "Configuración de refresh tokens inválida"
});

function invalidTokenError() {

    const error =
        new Error(
            INVALID_TOKEN_MESSAGE
        );

    error.statusCode = 401;

    return error;

}

/**
 * Emite un token nuevo. Un login crea una familia nueva:
 * varias sesiones del mismo usuario no se pisan.
 */
async function issueRefreshToken(userId) {

    const token =
        generateToken();

    const familyId =
        crypto.randomUUID();

    const result =
        await pool.query(
            `
            INSERT INTO refresh_tokens
            (
                user_id,
                token_hash,
                family_id,
                expires_at
            )
            VALUES
            (
                $1,
                $2,
                $3,
                CURRENT_TIMESTAMP
                    + ($4 || ' days')::interval
            )
            RETURNING expires_at
            `,
            [
                userId,
                hashToken(token),
                familyId,
                String(TOKEN_TTL_DAYS)
            ]
        );

    return {
        token,
        familyId,
        expiresAt:
            result.rows[0].expires_at
    };

}

/**
 * Rota un token: lo revoca y emite uno nuevo de la misma
 * familia.
 *
 * Un token ya revocado solo puede ser una copia robada, asi
 * que se revoca la familia entera. La comprobacion y la
 * rotacion van en la misma transaccion con FOR UPDATE: dos
 * peticiones simultaneas no pueden rotar el mismo token dos
 * veces.
 */
async function rotateRefreshToken(
    rawToken,
    options = {}
) {

    const tokenHash =
        hashToken(rawToken);

    const client =
        await pool.connect();

    let result = null;
    let rejection = null;

    try {

        await client.query("BEGIN");

        const found =
            await client.query(
                `
                SELECT id,
                       user_id,
                       family_id,
                       revoked_at IS NOT NULL AS revoked,
                       expires_at <= CURRENT_TIMESTAMP
                           AS expired
                FROM refresh_tokens
                WHERE token_hash = $1
                FOR UPDATE
                `,
                [tokenHash]
            );

        const row =
            found.rows[0];

        if (
            !row ||
            (
                options.userId !== undefined &&
                row.user_id !== options.userId
            )
        ) {

            rejection =
                invalidTokenError();

        } else if (row.revoked) {

            await client.query(
                `
                UPDATE refresh_tokens
                SET revoked_at = CURRENT_TIMESTAMP
                WHERE family_id = $1
                AND revoked_at IS NULL
                `,
                [row.family_id]
            );

            rejection =
                invalidTokenError();

        } else if (row.expired) {

            rejection =
                invalidTokenError();

        } else {

            const token =
                generateToken();

            const inserted =
                await client.query(
                    `
                    INSERT INTO refresh_tokens
                    (
                        user_id,
                        token_hash,
                        family_id,
                        expires_at
                    )
                    VALUES
                    (
                        $1,
                        $2,
                        $3,
                        CURRENT_TIMESTAMP
                            + ($4 || ' days')::interval
                    )
                    RETURNING id, expires_at
                    `,
                    [
                        row.user_id,
                        hashToken(token),
                        row.family_id,
                        String(TOKEN_TTL_DAYS)
                    ]
                );

            await client.query(
                `
                UPDATE refresh_tokens
                SET revoked_at = CURRENT_TIMESTAMP,
                    replaced_by = $2
                WHERE id = $1
                `,
                [
                    row.id,
                    inserted.rows[0].id
                ]
            );

            result = {
                token,
                userId: row.user_id,
                familyId: row.family_id,
                expiresAt:
                    inserted.rows[0].expires_at
            };

        }

        /**
         * Se confirma tambien el rechazo: la revocacion de la
         * familia por reutilizacion tiene que persistir.
         */
        await client.query("COMMIT");

    } catch (error) {

        await client
            .query("ROLLBACK")
            .catch(() => {});

        throw error;

    } finally {

        client.release();

    }

    if (rejection) {
        throw rejection;
    }

    return result;

}

/**
 * Logout: borra la fila del token presentado. Un token con
 * formato invalido tambien cierra la sesion, porque el
 * cliente va a perder la cookie igualmente.
 */
async function revokeRefreshToken(rawToken) {

    let tokenHash;

    try {

        tokenHash =
            hashToken(rawToken);

    } catch (error) {

        return false;

    }

    const result =
        await pool.query(
            `
            DELETE FROM refresh_tokens
            WHERE token_hash = $1
            `,
            [tokenHash]
        );

    return result.rowCount > 0;

}

module.exports = {
    issueRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken
};
