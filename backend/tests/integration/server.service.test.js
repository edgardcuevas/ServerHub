/**
 * Pruebas de integracion de server.service.
 *
 * Cubre el ciclo real de un servidor: alta con hash de la
 * clave administrativa, listado con estado de conexion,
 * consulta, actualizacion, borrado en transaccion con su
 * agente y auditoria, metricas, agente y verificacion de la
 * clave.
 *
 * El aislamiento es el habitual: usuario y servidores propios
 * por prueba, limpieza acotada por id y ninguna operacion
 * global.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const bcrypt =
    require("bcrypt");

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    createTestServer,
    createTestAgent,
    cleanupTestData,
    closeTestPool
} = require(
    "../helpers/database.helper"
);

const {
    createServer,
    getServers,
    getServerById,
    updateServer,
    deleteServer,
    getServerMetrics,
    getLatestMetrics,
    getServerAgent,
    verifyServerPassword
} = require(
    "../../src/services/server.service"
);

const ADMIN_PASSWORD =
    "ClaveAdmin1";

const trackedUserIds = [];
const trackedServerIds = [];

let usuario;
let otroUsuario;
let servidor;

async function crearServidorDePrueba(
    options = {}
) {

    const server =
        await createServer(
            options.userId || usuario.id,
            {
                name:
                    options.name ||
                    `servidor-${Date.now()}-${trackedServerIds.length}`,
                description:
                    options.description ||
                    "servidor de pruebas",
                adminPassword:
                    options.adminPassword ||
                    ADMIN_PASSWORD
            }
        );

    trackedServerIds.push(
        server.id
    );

    return server;

}

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    usuario =
        await createTestUser();

    otroUsuario =
        await createTestUser();

    trackedUserIds.push(
        usuario.id,
        otroUsuario.id
    );

    servidor =
        await crearServidorDePrueba();

});

after(async () => {

    await cleanupTestData({
        userIds: trackedUserIds,
        serverIds: trackedServerIds
    });

    await closeTestPool();

});

test(
    "createServer exige nombre y clave administrativa",
    async () => {

        await assert.rejects(
            () => createServer(
                usuario.id,
                {
                    adminPassword:
                        ADMIN_PASSWORD
                }
            ),
            /nombre del servidor es obligatorio/
        );

        await assert.rejects(
            () => createServer(
                usuario.id,
                {
                    name:
                        "sin-clave"
                }
            ),
            /clave administrativa es obligatoria/
        );

    }
);

test(
    "createServer guarda el hash y no lo devuelve",
    async () => {

        const creado =
            await crearServidorDePrueba({
                name:
                    "servidor-con-hash",
                description:
                    "alta real"
            });

        assert.equal(
            creado.name,
            "servidor-con-hash"
        );

        assert.equal(
            creado.description,
            "alta real"
        );

        assert.equal(
            creado.admin_password_hash,
            undefined,
            "el hash nunca debe salir del servicio"
        );

        const fila =
            await getTestPool().query(
                `
                SELECT admin_password_hash
                FROM servers
                WHERE id = $1
                `,
                [creado.id]
            );

        const hash =
            fila.rows[0]
                .admin_password_hash;

        assert.match(
            hash,
            /^\$2[aby]\$12\$/
        );

        assert.equal(
            await bcrypt.compare(
                ADMIN_PASSWORD,
                hash
            ),
            true
        );

        const auditoria =
            await getTestPool().query(
                `
                SELECT details
                FROM audit_logs
                WHERE event_type = 'SERVER_CREATED'
                AND details->>'serverId' = $1
                `,
                [String(creado.id)]
            );

        assert.equal(
            auditoria.rows.length,
            1
        );

        assert.equal(
            auditoria.rows[0]
                .details.name,
            "servidor-con-hash"
        );

        assert.equal(
            auditoria.rows[0]
                .details.userId,
            usuario.id
        );

    }
);

test(
    "getServers calcula online y offline por last_seen",
    async () => {

        const online =
            await createTestServer({
                userId:
                    usuario.id
            });

        trackedServerIds.push(
            online.id
        );

        const offline =
            await createTestServer({
                userId:
                    usuario.id
            });

        trackedServerIds.push(
            offline.id
        );

        const agenteOnline =
            await createTestAgent({
                serverId:
                    online.id
            });

        const agenteOffline =
            await createTestAgent({
                serverId:
                    offline.id
            });

        await getTestPool().query(
            `
            UPDATE agents
            SET last_seen = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [agenteOnline.id]
        );

        await getTestPool().query(
            `
            UPDATE agents
            SET last_seen =
                CURRENT_TIMESTAMP - INTERVAL '10 minutes'
            WHERE id = $1
            `,
            [agenteOffline.id]
        );

        const pagina =
            await getServers(
                usuario.id,
                {
                    limit: 100
                }
            );

        const porId =
            new Map(
                pagina.servers.map(
                    server => [
                        server.id,
                        server
                    ]
                )
            );

        assert.equal(
            porId.get(online.id)
                .connectionStatus,
            "online"
        );

        assert.equal(
            porId.get(offline.id)
                .connectionStatus,
            "offline"
        );

    }
);

test(
    "getServerById respeta la propiedad",
    async () => {

        const propio =
            await getServerById(
                usuario.id,
                servidor.id
            );

        assert.equal(
            propio.id,
            servidor.id
        );

        assert.equal(
            propio.admin_password_hash,
            undefined
        );

        const ajeno =
            await getServerById(
                otroUsuario.id,
                servidor.id
            );

        assert.equal(
            ajeno,
            undefined
        );

    }
);

test(
    "updateServer actualiza solo el servidor del usuario",
    async () => {

        const actualizado =
            await updateServer(
                usuario.id,
                servidor.id,
                {
                    name:
                        "servidor-renombrado",
                    description:
                        "nueva descripcion",
                    status:
                        "maintenance"
                }
            );

        assert.equal(
            actualizado.name,
            "servidor-renombrado"
        );

        assert.equal(
            actualizado.description,
            "nueva descripcion"
        );

        assert.equal(
            actualizado.status,
            "maintenance"
        );

        const ajeno =
            await updateServer(
                otroUsuario.id,
                servidor.id,
                {
                    name:
                        "no-debe-cambiar",
                    description:
                        "ajena",
                    status:
                        "offline"
                }
            );

        assert.equal(
            ajeno,
            undefined
        );

        const fila =
            await getServerById(
                usuario.id,
                servidor.id
            );

        assert.equal(
            fila.name,
            "servidor-renombrado"
        );

    }
);

test(
    "deleteServer borra el agente y deja auditoria",
    async () => {

        const aBorrar =
            await crearServidorDePrueba({
                name:
                    "servidor-a-borrar"
            });

        const agente =
            await createTestAgent({
                serverId:
                    aBorrar.id
            });

        const borrado =
            await deleteServer(
                usuario.id,
                aBorrar.id
            );

        assert.equal(
            borrado.id,
            aBorrar.id
        );

        const pool =
            getTestPool();

        const servidorRestante =
            await pool.query(
                "SELECT id FROM servers WHERE id = $1",
                [aBorrar.id]
            );

        assert.equal(
            servidorRestante.rows.length,
            0
        );

        const agenteRestante =
            await pool.query(
                "SELECT id FROM agents WHERE id = $1",
                [agente.id]
            );

        assert.equal(
            agenteRestante.rows.length,
            0
        );

        const auditoria =
            await pool.query(
                `
                SELECT details
                FROM audit_logs
                WHERE event_type = 'SERVER_DELETED'
                AND details->>'serverId' = $1
                `,
                [String(aBorrar.id)]
            );

        assert.equal(
            auditoria.rows.length,
            1
        );

        assert.equal(
            auditoria.rows[0]
                .details.name,
            "servidor-a-borrar"
        );

    }
);

test(
    "deleteServer rechaza un servidor ajeno sin tocarlo",
    async () => {

        const ajeno =
            await createTestServer({
                userId:
                    otroUsuario.id
            });

        trackedServerIds.push(
            ajeno.id
        );

        await assert.rejects(
            () => deleteServer(
                usuario.id,
                ajeno.id
            ),
            /Servidor no encontrado/
        );

        const fila =
            await getTestPool().query(
                "SELECT id FROM servers WHERE id = $1",
                [ajeno.id]
            );

        assert.equal(
            fila.rows.length,
            1
        );

    }
);

test(
    "getServerMetrics devuelve las metricas del agente en orden",
    async () => {

        const conMetricas =
            await crearServidorDePrueba();

        const agente =
            await createTestAgent({
                serverId:
                    conMetricas.id
            });

        const pool =
            getTestPool();

        for (
            const [cpu, ram, disk] of [
                [10, 20, 30],
                [40, 50, 60],
                [70, 80, 90]
            ]
        ) {

            await pool.query(
                `
                INSERT INTO server_metrics
                (
                    agent_id,
                    cpu_usage,
                    ram_usage,
                    disk_usage
                )
                VALUES ($1, $2, $3, $4)
                `,
                [
                    agente.id,
                    cpu,
                    ram,
                    disk
                ]
            );

        }

        const metricas =
            await getServerMetrics(
                usuario.id,
                conMetricas.id
            );

        assert.equal(
            metricas.length,
            3
        );

        assert.equal(
            Number(metricas[0].cpu_usage),
            70
        );

        assert.equal(
            Number(metricas[2].disk_usage),
            30
        );

        await assert.rejects(
            () => getServerMetrics(
                otroUsuario.id,
                conMetricas.id
            ),
            /Servidor no encontrado/
        );

    }
);

test(
    "getLatestMetrics devuelve la ultima metrica y el estado",
    async () => {

        const conMetricas =
            await crearServidorDePrueba();

        const agente =
            await createTestAgent({
                serverId:
                    conMetricas.id
            });

        await getTestPool().query(
            `
            UPDATE agents
            SET last_seen = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [agente.id]
        );

        await getTestPool().query(
            `
            INSERT INTO server_metrics
            (
                agent_id,
                cpu_usage,
                ram_usage,
                disk_usage
            )
            VALUES ($1, 11, 22, 33)
            `,
            [agente.id]
        );

        const datos =
            await getLatestMetrics(
                usuario.id,
                conMetricas.id
            );

        assert.equal(
            datos.serverId,
            conMetricas.id
        );

        assert.equal(
            datos.connectionStatus,
            "online"
        );

        assert.equal(
            Number(datos.metrics.cpu_usage),
            11
        );

        const sinAgente =
            await crearServidorDePrueba();

        const vacio =
            await getLatestMetrics(
                usuario.id,
                sinAgente.id
            );

        assert.equal(
            vacio.connectionStatus,
            "offline"
        );

        assert.equal(
            vacio.metrics,
            null
        );

    }
);

test(
    "getServerAgent respeta la propiedad y el estado",
    async () => {

        const conAgente =
            await crearServidorDePrueba();

        const agente =
            await createTestAgent({
                serverId:
                    conAgente.id
            });

        await getTestPool().query(
            `
            UPDATE agents
            SET last_seen = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [agente.id]
        );

        const datos =
            await getServerAgent(
                usuario.id,
                conAgente.id
            );

        assert.equal(
            datos.id,
            agente.id
        );

        assert.equal(
            datos.connectionStatus,
            "online"
        );

        await assert.rejects(
            () => getServerAgent(
                otroUsuario.id,
                conAgente.id
            ),
            /Agente no encontrado/
        );

        const sinAgente =
            await crearServidorDePrueba();

        await assert.rejects(
            () => getServerAgent(
                usuario.id,
                sinAgente.id
            ),
            /Agente no encontrado/
        );

    }
);

test(
    "verifyServerPassword acierta, falla y respeta la propiedad",
    async () => {

        assert.equal(
            await verifyServerPassword(
                usuario.id,
                servidor.id,
                ADMIN_PASSWORD
            ),
            true
        );

        assert.equal(
            await verifyServerPassword(
                usuario.id,
                servidor.id,
                "ClaveIncorrecta1"
            ),
            false
        );

        await assert.rejects(
            () => verifyServerPassword(
                otroUsuario.id,
                servidor.id,
                ADMIN_PASSWORD
            ),
            /Servidor no encontrado/
        );

    }
);
