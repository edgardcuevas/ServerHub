const pool = require("../config/db");
const {
    decryptValue
} = require("../utils/application-secret.util");

async function attachCommandSecrets(command) {
    if (!command?.payload) {
        return command;
    }

    if (
        command.command_type === "DB_CREATE" &&
        command.payload.databaseId
    ) {
        const result = await pool.query(
            `
            SELECT encrypted_password, password_iv,
                   password_auth_tag
            FROM managed_databases
            WHERE id = $1
            `,
            [command.payload.databaseId]
        );
        const secret = result.rows[0];
        if (!secret) {
            throw new Error(
                "No se encontró el secreto de la base de datos para provisionarla"
            );
        }
        command.payload = {
            ...command.payload,
            password: decryptValue({
                encrypted_value: secret.encrypted_password,
                iv: secret.password_iv,
                auth_tag: secret.password_auth_tag
            })
        };
    }

    if (
        command.command_type === "APP_DEPLOY" &&
        command.payload.applicationId
    ) {
        const result = await pool.query(
            `
            SELECT key, encrypted_value, iv, auth_tag
            FROM env_vars
            WHERE application_id = $1
              AND left(key, 23) = 'SERVERHUB_DATABASE_URL_'
            `,
            [command.payload.applicationId]
        );
        command.payload.env = {
            ...(command.payload.env || {}),
            ...Object.fromEntries(
                result.rows.map(row => [
                    row.key,
                    decryptValue(row)
                ])
            )
        };
    }

    return command;
}

async function createCommand(
    agentId,
    commandType,
    payload = {}
) {

    const result =
        await pool.query(
            `
            INSERT INTO agent_commands
            (
                agent_id,
                command_type,
                payload
            )
            VALUES ($1, $2, $3)
            RETURNING *
            `,
            [
                agentId,
                commandType,
                payload
            ]
        );

    return result.rows[0];
}

async function getPendingCommand(
    agentId
) {

    const client =
        await pool.connect();

    try {

        await client.query(
            "BEGIN"
        );

        const result =
            await client.query(
                `
                SELECT *
                FROM agent_commands
                WHERE agent_id = $1
                AND status = 'PENDING'
                ORDER BY id ASC
                LIMIT 1
                FOR UPDATE
                `,
                [agentId]
            );

        const command =
            result.rows[0];

        if (!command) {

            await client.query(
                "COMMIT"
            );

            return null;

        }

        await client.query(
            `
            UPDATE agent_commands
            SET status = 'IN_PROGRESS'
            WHERE id = $1
            `,
            [command.id]
        );

        command.status =
            "IN_PROGRESS";

        await client.query(
            "COMMIT"
        );

        return await attachCommandSecrets(command);

    } catch (error) {

        await client.query(
            "ROLLBACK"
        );

        throw error;

    } finally {

        client.release();

    }

}

async function completeCommand(
    commandId,
    resultData,
    status = "COMPLETED"
) {

    const result =
        await pool.query(
            `
            UPDATE agent_commands
            SET
                status = $3,
                result = $2,
                executed_at = CURRENT_TIMESTAMP
            WHERE id = $1
            RETURNING *
            `,
            [
                commandId,
                resultData,
                status
            ]
        );

    return result.rows[0];

}

/**
 * Toma comandos pendientes y los marca IN_PROGRESS en una sola
 * sentencia.
 *
 * Antes eran tres: BEGIN, SELECT ... FOR UPDATE, UPDATE y COMMIT.
 * El agente la llama cada segundo. UPDATE ... RETURNING es
 * atomico por si solo, y las filas ya vuelven con el estado
 * nuevo.
 *
 * SKIP LOCKED evita que dos llamadas simultaneas del mismo
 * agente se bloqueen: la segunda salta las filas ya tomadas.
 */
async function getPendingCommands(
    agentId,
    limit = 5
) {

    const result =
        await pool.query(
            `
            UPDATE agent_commands AS c
            SET status = 'IN_PROGRESS'
            WHERE c.id IN (
                SELECT id
                FROM agent_commands
                WHERE agent_id = $1
                AND status = 'PENDING'
                ORDER BY id ASC
                LIMIT $2
                FOR UPDATE SKIP LOCKED
            )
            RETURNING c.*
            `,
            [
                agentId,
                limit
            ]
        );

    /**
     * UPDATE ... RETURNING no garantiza el orden en que devuelve
     * las filas, aunque el SELECT de dentro este ordenado. El
     * agente las ejecuta en el orden recibido, asi que se ordena
     * aqui.
     *
     * Que se ordene en JavaScript y no en SQL no es solo
     * comodo: asi el orden no depende de como interprete el
     * planificador la sentencia.
     */
    const commands = result.rows.sort(
        (a, b) => a.id - b.id
    );
    return Promise.all(
        commands.map(attachCommandSecrets)
    );

}

module.exports = {
    createCommand,
    getPendingCommand,
    completeCommand,
    getPendingCommands,
    attachCommandSecrets
};
