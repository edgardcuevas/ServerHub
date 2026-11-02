/**
 * Pruebas de integracion de las ventanas de mantenimiento.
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
    createTestUser,
    createTestServer,
    cleanupTestData,
    closeTestPool
} = require("../helpers/database.helper");

const service = require(
    "../../src/services/maintenance.service"
);

const TRACKED_USER_IDS = [];
const TRACKED_SERVER_IDS = [];

async function crearServidor() {

    const user = await createTestUser();

    TRACKED_USER_IDS.push(user.id);

    const server = await createTestServer({
        userId: user.id
    });

    TRACKED_SERVER_IDS.push(server.id);

    return {
        userId: user.id,
        serverId: server.id
    };

}

function enHoras(horas) {

    return new Date(
        Date.now() + horas * 60 * 60 * 1000
    ).toISOString();

}

before(async () => {

    const info = await verifyTestConnection();

    assert.equal(info.database, "serverhub_test");

});

after(async () => {

    await cleanupTestData({
        userIds: TRACKED_USER_IDS,
        serverIds: TRACKED_SERVER_IDS
    });

    await closeTestPool();

});

test(
    "una ventana en curso se marca como activa",
    async () => {

        const { userId, serverId } = await crearServidor();

        const window = await service.createWindow(
            userId,
            serverId,
            {
                startsAt: enHoras(-1),
                endsAt: enHoras(1),
                reason: "Backup"
            }
        );

        assert.equal(window.server_id, serverId);

        const windows = await service.listWindows(
            userId,
            serverId
        );

        assert.equal(windows.length, 1);
        assert.equal(windows[0].is_active, true);

    }
);

test(
    "una ventana pasada no se marca como activa",
    async () => {

        const { userId, serverId } = await crearServidor();

        await service.createWindow(
            userId,
            serverId,
            {
                startsAt: enHoras(-3),
                endsAt: enHoras(-2)
            }
        );

        const windows = await service.listWindows(
            userId,
            serverId
        );

        assert.equal(windows[0].is_active, false);

    }
);

test(
    "rechaza una ventana cuyo fin no es posterior al inicio",
    async () => {

        const { userId, serverId } = await crearServidor();

        await assert.rejects(
            () => service.createWindow(
                userId,
                serverId,
                {
                    startsAt: enHoras(1),
                    endsAt: enHoras(1)
                }
            ),
            /posterior/
        );

    }
);

test(
    "otro usuario no puede listar ni borrar la ventana",
    async () => {

        const { userId, serverId } = await crearServidor();

        const otro = await crearUsuario();

        const window = await service.createWindow(
            userId,
            serverId,
            {
                startsAt: enHoras(-1),
                endsAt: enHoras(1)
            }
        );

        await assert.rejects(
            () => service.listWindows(otro.id, serverId),
            /no encontrado/i
        );

        await assert.rejects(
            () => service.deleteWindow(
                otro.id,
                serverId,
                window.id
            ),
            /no encontrada/i
        );

    }
);

test(
    "el propietario puede borrar la ventana",
    async () => {

        const { userId, serverId } = await crearServidor();

        const window = await service.createWindow(
            userId,
            serverId,
            {
                startsAt: enHoras(-1),
                endsAt: enHoras(1)
            }
        );

        const borrada = await service.deleteWindow(
            userId,
            serverId,
            window.id
        );

        assert.equal(borrada.id, window.id);

        const windows = await service.listWindows(
            userId,
            serverId
        );

        assert.equal(windows.length, 0);

    }
);

async function crearUsuario() {

    const user = await createTestUser();

    TRACKED_USER_IDS.push(user.id);

    return user;

}
