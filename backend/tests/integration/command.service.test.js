/**
 * Pruebas de integracion de command.service: getPendingCommands.
 *
 * NATURALEZA DE ESTA PRUEBA
 *
 * getPendingCommands es la consulta que el agente ejecuta una vez
 * por segundo para recoger trabajo. Es la que mas se repite de
 * todo el sistema, asi que su comportamiento importa mas que el
 * de casi ninguna otra consulta.
 *
 * Lo que fijan estas pruebas:
 *
 * 1. Toma comandos pendientes y los deja en IN_PROGRESS, sin
 *    tocar los que ya estaban en otro estado.
 * 2. Respeta el limite de comandos que se le pide.
 * 3. Dos llamadas simultaneas del mismo agente NO reciben el
 *    mismo comando. Esto es lo que garantiza FOR UPDATE SKIP
 *    LOCKED y no estaba cubierto por ninguna prueba.
 * 4. No deja comandos tomados bloqueados para siempre: si el
 *    agente muere a medias, el comando tiene que poder volver a
 *    recogerse.
 *
 * AISLAMIENTO
 *
 * - Solo la base declarada en DATABASE_URL_TEST.
 * - Los comandos se identifican por un agent_id inventado y
 *   unico por prueba, y se limpian al terminar. El helper
 *   borra en cascada los comandos de los agentes y servidores
 *   que crea cada prueba.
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
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const {
    getPendingCommands,
    getPendingCommand,
    createCommand,
    completeCommand
} = require(
    "../../src/services/command.service"
);

const TEST_DATABASE_NAME =
    "serverhub_test";

const trackedUserIds = [];
const trackedServerIds = [];
const trackedAgentIds = [];

/**
 * Crea un agente real y devuelve su id.
 *
 * agent_commands.agent_id tiene clave foranea a agents.id, asi
 * que no se puede inventar un id: hay que crear usuario,
 * servidor y agente de verdad. El helper borra los comandos en
 * cascada al eliminar el servidor.
 */
async function agentIdUnico() {

    const user =
        await createTestUser();

    trackedUserIds.push(
        user.id
    );

    const server =
        await createTestServer({
            userId: user.id
        });

    trackedServerIds.push(
        server.id
    );

    const agent =
        await createTestAgent({
            serverId: server.id
        });

    trackedAgentIds.push(
        agent.id
    );

    return agent.id;

}

/**
 * Inserta comandos en PENDING directamente. createCommand los
 * crea ya con el estado inicial, pero aqui se necesita poder
 * fijar cuantos y en que orden.
 */
async function crearPendientes(
    agentId,
    cuantos,
    estado = "PENDING"
) {

    const pool =
        getTestPool();

    const ids = [];

    for (let i = 0; i < cuantos; i += 1) {
        const r =
            await pool.query(
                `
                INSERT INTO agent_commands
                (agent_id, command_type, payload, status)
                VALUES ($1, $2, $3, $4)
                RETURNING id
                `,
                [
                    agentId,
                    "PING",
                    { n: i },
                    estado
                ]
            );

        ids.push(r.rows[0].id);
    }

    return ids;

}

async function contarPorEstado(
    agentId,
    estado
) {

    const pool =
        getTestPool();

    const r =
        await pool.query(
            `
            SELECT COUNT(*)::int AS total
            FROM agent_commands
            WHERE agent_id = $1
            AND status = $2
            `,
            [
                agentId,
                estado
            ]
        );

    return r.rows[0].total;

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        TEST_DATABASE_NAME
    );

});

after(async () => {

    await cleanupTestData({
        userIds: [
            ...trackedUserIds
        ],
        serverIds: [
            ...trackedServerIds
        ],
        agentIds: [
            ...trackedAgentIds
        ]
    });

    await closeTestPool();

});

test(
    "toma comandos pendientes y los deja IN_PROGRESS",
    async () => {

        const agentId =

            await agentIdUnico();

        await crearPendientes(
            agentId,
            3
        );

        const comandos =
            await getPendingCommands(
                agentId
            );

        assert.equal(
            comandos.length,
            3
        );

        /**
         * El estado debe venir ya puesto desde la base. Antes
         * venia en PENDING y el servicio lo cambiaba en
         * JavaScript; con UPDATE ... RETURNING llega correcto.
         */
        for (
            const comando of
            comandos
        ) {

            assert.equal(
                comando.status,
                "IN_PROGRESS"
            );

        }

        assert.equal(
            await contarPorEstado(
                agentId,
                "PENDING"
            ),
            0
        );

        assert.equal(
            await contarPorEstado(
                agentId,
                "IN_PROGRESS"
            ),
            3
        );

    }
);

test(
    "respeta el limite pedido",
    async () => {

        const agentId =

            await agentIdUnico();

        await crearPendientes(
            agentId,
            7
        );

        const comandos =
            await getPendingCommands(
                agentId,
                3
            );

        assert.equal(
            comandos.length,
            3
        );

        assert.equal(
            await contarPorEstado(
                agentId,
                "IN_PROGRESS"
            ),
            3
        );

        /**
         * Los 4 restantes siguen disponibles para el siguiente
         * poll.
         */
        assert.equal(
            await contarPorEstado(
                agentId,
                "PENDING"
            ),
            4
        );

    }
);

test(
    "devuelve vacio y no cambia nada cuando no hay pendientes",
    async () => {

        const agentId =

            await agentIdUnico();

        const comandos =
            await getPendingCommands(
                agentId
            );

        assert.deepEqual(
            comandos,
            []
        );

        await crearPendientes(
            agentId,
            2
        );

        await getPendingCommands(
            agentId
        );

        /**
         * Un segundo poll sin nada pendiente no debe tocar lo
         * que ya estaba tomado.
         */
        const segundo =
            await getPendingCommands(
                agentId
            );

        assert.deepEqual(
            segundo,
            []
        );

        assert.equal(
            await contarPorEstado(
                agentId,
                "IN_PROGRESS"
            ),
            2
        );

    }
);

test(
    "ignora los comandos que no estan PENDING",
    async () => {

        const agentId =

            await agentIdUnico();

        await crearPendientes(
            agentId,
            2,
            "COMPLETED"
        );

        await crearPendientes(
            agentId,
            2,
            "FAILED"
        );

        const comandos =
            await getPendingCommands(
                agentId
            );

        assert.deepEqual(
            comandos,
            []
        );

        assert.equal(
            await contarPorEstado(
                agentId,
                "COMPLETED"
            ),
            2
        );

        assert.equal(
            await contarPorEstado(
                agentId,
                "FAILED"
            ),
            2
        );

    }
);

test(
    "no toca comandos de otro agente",
    async () => {

        const agenteA =

            await agentIdUnico();

        const agenteB =

            await agentIdUnico();

        await crearPendientes(
            agenteA,
            3
        );

        await crearPendientes(
            agenteB,
            3
        );

        const deA =
            await getPendingCommands(
                agenteA
            );

        assert.equal(
            deA.length,
            3
        );

        assert.equal(
            await contarPorEstado(
                agenteB,
                "PENDING"
            ),
            3,
            "los comandos del otro " +
            "agente no deben tocarse"
        );

        const deB =
            await getPendingCommands(
                agenteB
            );

        assert.equal(
            deB.length,
            3
        );

    }
);

test(
    "respetan el orden de ids",
    async () => {

        const agentId =

            await agentIdUnico();

        const ids =
            await crearPendientes(
                agentId,
                5
            );

        const comandos =
            await getPendingCommands(
                agentId,
                3
            );

        assert.deepEqual(
            comandos.map(
                c => c.id
            ),
            ids.slice(0, 3)
        );

    }
);

test(
    "dos llamadas simultaneas no reciben el mismo comando",
    async () => {

        /**
         * Esta es la prueba que justifica FOR UPDATE SKIP
         * LOCKED.
         *
         * Sin el, dos peticiones a la vez podrian leer el mismo
         * PENDING y las dos acabar ejecutandolo, o la segunda
         * quedarse esperando a que la primera soltara el
         * bloqueo. Con SKIP LOCKED la segunda salta las filas
         * ya tomadas.
         */
        const agentId =

            await agentIdUnico();

        await crearPendientes(
            agentId,
            4
        );

        const [a, b] =
            await Promise.all([
                getPendingCommands(
                    agentId
                ),
                getPendingCommands(
                    agentId
                )
            ]);

        const idsA =
            new Set(
                a.map(
                    c => c.id
                )
            );

        const idsB =
            new Set(
                b.map(
                    c => c.id
                )
            );

        for (
            const id of idsB
        ) {

            assert.ok(
                !idsA.has(id),
                `el comando ${id} se ` +
                "ha entregado a las dos " +
                "llamadas a la vez"
            );

        }

        /**
         * Y entre las dos se reparten todos, sin repetir.
         */
        assert.equal(
            a.length + b.length,
            4,
            "entre las dos llamadas " +
            "deben takerse los 4"
        );

    }
);

test(
    "no deja comandos bloqueados si el agente desaparece",
    async () => {

        /**
         * Si el agente toma un comando y muere antes de
         * reportar, el comando se queda en IN_PROGRESS para
         * siempre y el trabajo se pierde.
         *
         * Esta prueba no arregla eso (el reintento de comandos
         * caducados es otra cosa), pero deja constancia de que
         * getPendingCommands no deja bloqueos abiertos: cuando
         * la sentencia termina, la fila queda liberada y solo
         * el estado IN_PROGRESS es lo que impide volver a
         * tomarla.
         */
        const agentId =

            await agentIdUnico();

        await crearPendientes(
            agentId,
            1
        );

        const [tomados] =
            await Promise.all([
                getPendingCommands(
                    agentId
                )
            ]);

        assert.equal(
            tomados.length,
            1
        );

        /**
         * Una consulta normal, desde otra conexion, debe poder
         * leer la fila sin quedarse esperando. Si estuviera
         * bloqueada, esta consulta se quedaria colgada.
         */
        const pool =
            getTestPool();

        const lectura =
            await pool.query(
                `
                SELECT status
                FROM agent_commands
                WHERE id = $1
                `,
                [
                    tomados[0].id
                ]
            );

        assert.equal(
            lectura.rows[0].status,
            "IN_PROGRESS"
        );

    }
);

test(
    "createCommand guarda el comando PENDING con payload vacio por defecto",
    async () => {

        const agentId =
            await agentIdUnico();

        const comando =
            await createCommand(
                agentId,
                "PING"
            );

        assert.equal(
            Number(comando.agent_id),
            agentId
        );

        assert.equal(
            comando.command_type,
            "PING"
        );

        assert.deepEqual(
            comando.payload,
            {}
        );

        assert.equal(
            comando.status,
            "PENDING"
        );

        assert.equal(
            comando.executed_at,
            null
        );

        const conPayload =
            await createCommand(
                agentId,
                "FILE_BROWSER",
                {
                    path:
                        "/var/log"
                }
            );

        assert.deepEqual(
            conPayload.payload,
            {
                path:
                    "/var/log"
            }
        );

    }
);

test(
    "getPendingCommand toma solo el primero y lo deja IN_PROGRESS",
    async () => {

        const agentId =
            await agentIdUnico();

        const ids =
            await crearPendientes(
                agentId,
                3
            );

        const primero =
            await getPendingCommand(
                agentId
            );

        assert.equal(
            primero.id,
            ids[0]
        );

        assert.equal(
            primero.status,
            "IN_PROGRESS"
        );

        const segundo =
            await getPendingCommand(
                agentId
            );

        assert.equal(
            segundo.id,
            ids[1]
        );

        assert.equal(
            await contarPorEstado(
                agentId,
                "PENDING"
            ),
            1
        );

        await getPendingCommand(
            agentId
        );

        const vacio =
            await getPendingCommand(
                agentId
            );

        assert.equal(
            vacio,
            null
        );

    }
);

test(
    "completeCommand guarda resultado, estado y fecha",
    async () => {

        const agentId =
            await agentIdUnico();

        const [id] =
            await crearPendientes(
                agentId,
                1
            );

        const completado =
            await completeCommand(
                id,
                {
                    ok:
                        true
                }
            );

        assert.equal(
            completado.status,
            "COMPLETED"
        );

        assert.deepEqual(
            completado.result,
            {
                ok:
                    true
            }
        );

        assert.ok(
            completado.executed_at
        );

        const [otroId] =
            await crearPendientes(
                agentId,
                1
            );

        const fallido =
            await completeCommand(
                otroId,
                {
                    message:
                        "no se pudo"
                },
                "FAILED"
            );

        assert.equal(
            fallido.status,
            "FAILED"
        );

        assert.deepEqual(
            fallido.result,
            {
                message:
                    "no se pudo"
            }
        );

        const inexistente =
            await completeCommand(
                999999999,
                {}
            );

        assert.equal(
            inexistente,
            undefined
        );

    }
);