/**
 * Pruebas de integracion de file-transfer.service.
 *
 * Recorre el ciclo completo de una transferencia real:
 * creacion PENDING, arranque, progreso, finalizacion y fallo.
 * Tambien fija la caducidad de 30 minutos y que consultar un
 * id inexistente devuelve null sin lanzar.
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
    cleanupTestData,
    closeTestPool
} = require(
    "../helpers/database.helper"
);

const {
    createTransfer,
    getTransfer,
    startTransfer,
    completeTransfer,
    failTransfer,
    updateTransferProgress
} = require(
    "../../src/services/file-transfer.service"
);

const trackedUserIds = [];
const trackedServerIds = [];

let usuario;
let servidor;

before(async () => {

    const info =
        await verifyTestConnection();

    assert.equal(
        info.database,
        "serverhub_test"
    );

    usuario =
        await createTestUser();

    trackedUserIds.push(
        usuario.id
    );

    servidor =
        await createTestServer({
            userId:
                usuario.id
        });

    trackedServerIds.push(
        servidor.id
    );

});

after(async () => {

    await cleanupTestData({
        userIds: trackedUserIds,
        serverIds: trackedServerIds
    });

    await closeTestPool();

});

test(
    "createTransfer deja la transferencia PENDING con caducidad de 30 minutos",
    async () => {

        const antes =
            Date.now();

        const transfer =
            await createTransfer(
                usuario.id,
                servidor.id,
                "DOWNLOAD",
                "informe.pdf",
                "/var/log/informe.pdf"
            );

        const despues =
            Date.now();

        assert.match(
            transfer.transfer_id,
            /^[0-9a-f-]{36}$/
        );

        assert.equal(
            transfer.user_id,
            String(usuario.id)
        );

        assert.equal(
            transfer.server_id,
            String(servidor.id)
        );

        assert.equal(
            transfer.direction,
            "DOWNLOAD"
        );

        assert.equal(
            transfer.file_name,
            "informe.pdf"
        );

        assert.equal(
            transfer.file_path,
            "/var/log/informe.pdf"
        );

        assert.equal(
            transfer.status,
            "PENDING"
        );

        assert.equal(
            Number(transfer.bytes_transferred),
            0
        );

        const caduca =
            new Date(
                transfer.expires_at
            ).getTime();

        assert.ok(
            caduca >= antes + 29 * 60 * 1000,
            "no puede caducar antes de 29 minutos"
        );

        assert.ok(
            caduca <= despues + 31 * 60 * 1000,
            "no puede caducar despues de 31 minutos"
        );

    }
);

test(
    "getTransfer devuelve la fila y null si no existe",
    async () => {

        const transfer =
            await createTransfer(
                usuario.id,
                servidor.id,
                "UPLOAD",
                "notas.txt",
                "/tmp/notas.txt"
            );

        const leida =
            await getTransfer(
                transfer.transfer_id
            );

        assert.equal(
            leida.transfer_id,
            transfer.transfer_id
        );

        assert.equal(
            leida.direction,
            "UPLOAD"
        );

        const inexistente =
            await getTransfer(
                "00000000-0000-4000-8000-000000000000"
            );

        assert.equal(
            inexistente,
            null
        );

    }
);

test(
    "startTransfer marca IN_PROGRESS y sella started_at",
    async () => {

        const transfer =
            await createTransfer(
                usuario.id,
                servidor.id,
                "DOWNLOAD",
                "arranque.bin",
                "/tmp/arranque.bin"
            );

        await startTransfer(
            transfer.transfer_id
        );

        const leida =
            await getTransfer(
                transfer.transfer_id
            );

        assert.equal(
            leida.status,
            "IN_PROGRESS"
        );

        assert.ok(
            leida.started_at
        );

    }
);

test(
    "updateTransferProgress guarda los bytes transferidos",
    async () => {

        const transfer =
            await createTransfer(
                usuario.id,
                servidor.id,
                "DOWNLOAD",
                "progreso.bin",
                "/tmp/progreso.bin"
            );

        await updateTransferProgress(
            transfer.transfer_id,
            4096
        );

        const leida =
            await getTransfer(
                transfer.transfer_id
            );

        assert.equal(
            Number(leida.bytes_transferred),
            4096
        );

        await updateTransferProgress(
            transfer.transfer_id,
            8192
        );

        const actualizada =
            await getTransfer(
                transfer.transfer_id
            );

        assert.equal(
            Number(actualizada.bytes_transferred),
            8192
        );

    }
);

test(
    "completeTransfer marca COMPLETED y sella completed_at",
    async () => {

        const transfer =
            await createTransfer(
                usuario.id,
                servidor.id,
                "UPLOAD",
                "completa.bin",
                "/tmp/completa.bin"
            );

        await startTransfer(
            transfer.transfer_id
        );

        await updateTransferProgress(
            transfer.transfer_id,
            1024
        );

        await completeTransfer(
            transfer.transfer_id
        );

        const leida =
            await getTransfer(
                transfer.transfer_id
            );

        assert.equal(
            leida.status,
            "COMPLETED"
        );

        assert.equal(
            Number(leida.bytes_transferred),
            1024
        );

        assert.ok(
            leida.started_at
        );

        assert.ok(
            leida.completed_at
        );

    }
);

test(
    "failTransfer marca FAILED y conserva el motivo",
    async () => {

        const transfer =
            await createTransfer(
                usuario.id,
                servidor.id,
                "DOWNLOAD",
                "falla.bin",
                "/tmp/falla.bin"
            );

        await startTransfer(
            transfer.transfer_id
        );

        await failTransfer(
            transfer.transfer_id,
            "El agente no respondio"
        );

        const leida =
            await getTransfer(
                transfer.transfer_id
            );

        assert.equal(
            leida.status,
            "FAILED"
        );

        assert.equal(
            leida.error_message,
            "El agente no respondio"
        );

    }
);

test(
    "las actualizaciones de un id inexistente no lanzan",
    async () => {

        const inexistente =
            "00000000-0000-4000-8000-000000000001";

        await startTransfer(
            inexistente
        );

        await updateTransferProgress(
            inexistente,
            10
        );

        await completeTransfer(
            inexistente
        );

        await failTransfer(
            inexistente,
            "sin fila"
        );

        const fila =
            await getTestPool().query(
                `
                SELECT COUNT(*)::int AS total
                FROM file_transfers
                WHERE transfer_id = $1
                `,
                [inexistente]
            );

        assert.equal(
            fila.rows[0].total,
            0
        );

    }
);
