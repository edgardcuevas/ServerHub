const pool = require("../config/db");

const {
    createAuditLog
} = require("./audit.service");

/**
 * Ventanas de mantenimiento puntuales.
 *
 * Mientras NOW() cae dentro del rango, el job de alertas ignora
 * ese servidor. No se borran ni resuelven alertas existentes:
 * simplemente no se generan nuevas hasta que termina.
 */

function serverNotFound() {

    const error = new Error("Servidor no encontrado");
    error.statusCode = 404;
    return error;

}

function windowNotFound() {

    const error = new Error("Ventana de mantenimiento no encontrada");
    error.statusCode = 404;
    return error;

}

function invalidRange() {

    const error = new Error(
        "El fin de la ventana debe ser posterior al inicio"
    );
    error.statusCode = 400;
    return error;

}

async function assertServerOwned(userId, serverId) {

    const result = await pool.query(
        `
        SELECT id
        FROM servers
        WHERE id = $1
        AND user_id = $2
        `,
        [serverId, userId]
    );

    if (!result.rows[0]) {

        throw serverNotFound();

    }

}

async function listWindows(userId, serverId) {

    await assertServerOwned(userId, serverId);

    const result = await pool.query(
        `
        SELECT
            id,
            server_id,
            starts_at,
            ends_at,
            reason,
            created_by,
            created_at,
            (
                CURRENT_TIMESTAMP BETWEEN starts_at AND ends_at
            ) AS is_active
        FROM maintenance_windows
        WHERE server_id = $1
        ORDER BY starts_at DESC
        `,
        [serverId]
    );

    return result.rows;

}

async function createWindow(userId, serverId, data) {

    await assertServerOwned(userId, serverId);

    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);

    if (
        Number.isNaN(startsAt.getTime()) ||
        Number.isNaN(endsAt.getTime())
    ) {

        const error = new Error("Fechas no válidas");
        error.statusCode = 400;
        throw error;

    }

    if (endsAt <= startsAt) {

        throw invalidRange();

    }

    const result = await pool.query(
        `
        INSERT INTO maintenance_windows
        (
            server_id,
            starts_at,
            ends_at,
            reason,
            created_by
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        `,
        [
            serverId,
            startsAt.toISOString(),
            endsAt.toISOString(),
            data.reason || null,
            userId
        ]
    );

    const window = result.rows[0];

    await createAuditLog(
        "MAINTENANCE_WINDOW_CREATED",
        {
            windowId: window.id,
            serverId,
            userId,
            startsAt: window.starts_at,
            endsAt: window.ends_at
        }
    );

    return window;

}

async function deleteWindow(userId, serverId, windowId) {

    const result = await pool.query(
        `
        DELETE FROM maintenance_windows mw
        USING servers s
        WHERE mw.id = $1
        AND mw.server_id = $2
        AND s.id = mw.server_id
        AND s.user_id = $3
        RETURNING mw.id, mw.server_id, mw.starts_at, mw.ends_at
        `,
        [windowId, serverId, userId]
    );

    const window = result.rows[0];

    if (!window) {

        throw windowNotFound();

    }

    await createAuditLog(
        "MAINTENANCE_WINDOW_DELETED",
        {
            windowId: window.id,
            serverId,
            userId
        }
    );

    return window;

}

module.exports = {
    listWindows,
    createWindow,
    deleteWindow
};
