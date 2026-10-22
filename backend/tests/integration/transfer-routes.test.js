/**
 * Pruebas de integracion de las rutas que crean
 * transferencias de archivos.
 *
 * La descarga y la subida reales necesitan un agente
 * conectado, pero la creacion de la transferencia y el
 * contrato de sesion administrativa se pueden validar por
 * HTTP: direccion, nombre de archivo (POSIX y Windows),
 * estado inicial y 404/401 antes de abrir el stream.
 */

const {
    test,
    before,
    after
} = require("node:test");

const assert =
    require("node:assert/strict");

const jwt =
    require("jsonwebtoken");

const request =
    require("supertest");

const {
    verifyTestConnection,
    getTestPool,
    createTestUser,
    cleanupTestData,
    closeTestPool
} = require(
    "../helpers/database.helper"
);

const app =
    require("../../src/app");

const {
    JWT_SECRET
} = require(
    "../../src/config/env"
);

const {
    createServer
} = require(
    "../../src/services/server.service"
);

const {
    createAdminSession
} = require(
    "../../src/services/admin-session.service"
);

const ADMIN_PASSWORD =
    "ClaveAdmin1";

const trackedUserIds = [];
const trackedServerIds = [];

let usuario;
let servidor;
let token;
let adminToken;

function autorizado(peticion) {

    return peticion.set(
        "Authorization",
        "Bearer " + token
    );

}

async function crearTransferencia(
    ruta,
    cuerpo
) {

    return await autorizado(
        request(app)
            .post(
                `/api/transfers/${servidor.id}/${ruta}`
            )
            .set(
                "x-admin-session",
                adminToken
            )
    ).send(cuerpo);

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

    trackedUserIds.push(
        usuario.id
    );

    servidor =
        await createServer(
            usuario.id,
            {
                name:
                    "servidor-transferencias",
                description:
                    "rutas de archivos",
                adminPassword:
                    ADMIN_PASSWORD
            }
        );

    trackedServerIds.push(
        servidor.id
    );

    token =
        jwt.sign(
            {
                id: usuario.id,
                email: usuario.email
            },
            JWT_SECRET,
            {
                expiresIn: "15m"
            }
        );

    const sesion =
        await createAdminSession(
            usuario.id,
            servidor.id
        );

    adminToken =
        sesion.token;

});

after(async () => {

    await cleanupTestData({
        userIds: trackedUserIds,
        serverIds: trackedServerIds
    });

    await closeTestPool();

});

test(
    "crear una transferencia exige autenticacion y sesion administrativa",
    async () => {

        const sinSesion =
            await request(app)
                .post(
                    `/api/transfers/${servidor.id}/download`
                )
                .send({
                    filePath:
                        "/tmp/a.txt"
                });

        assert.equal(
            sinSesion.status,
            401
        );

        const sinAdmin =
            await autorizado(
                request(app)
                    .post(
                        `/api/transfers/${servidor.id}/download`
                    )
            ).send({
                filePath:
                    "/tmp/a.txt"
            });

        assert.equal(
            sinAdmin.status,
            401
        );

        const filas =
            await getTestPool().query(
                `
                SELECT COUNT(*)::int AS total
                FROM file_transfers
                WHERE server_id = $1
                `,
                [servidor.id]
            );

        assert.equal(
            filas.rows[0].total,
            0
        );

    }
);

test(
    "una descarga guarda el nombre base y el estado PENDING",
    async () => {

        const respuesta =
            await crearTransferencia(
                "download",
                {
                    filePath:
                        "/var/log/aplicacion.log"
                }
            );

        assert.equal(
            respuesta.status,
            201
        );

        assert.equal(
            respuesta.body.success,
            true
        );

        assert.equal(
            respuesta.body.status,
            "PENDING"
        );

        assert.match(
            respuesta.body.transferId,
            /^[0-9a-f-]{36}$/
        );

        const fila =
            await getTestPool().query(
                `
                SELECT *
                FROM file_transfers
                WHERE transfer_id = $1
                `,
                [respuesta.body.transferId]
            );

        assert.equal(
            fila.rows.length,
            1
        );

        assert.equal(
            fila.rows[0].direction,
            "DOWNLOAD"
        );

        assert.equal(
            fila.rows[0].file_name,
            "aplicacion.log"
        );

        assert.equal(
            fila.rows[0].file_path,
            "/var/log/aplicacion.log"
        );

        assert.equal(
            Number(fila.rows[0].user_id),
            usuario.id
        );

        assert.equal(
            Number(fila.rows[0].server_id),
            servidor.id
        );

    }
);

test(
    "una subida acepta rutas de Windows y conserva el nombre base",
    async () => {

        const respuesta =
            await crearTransferencia(
                "upload",
                {
                    filePath:
                        "C:\\temp\\informe final.txt"
                }
            );

        assert.equal(
            respuesta.status,
            201
        );

        const fila =
            await getTestPool().query(
                `
                SELECT direction, file_name, file_path
                FROM file_transfers
                WHERE transfer_id = $1
                `,
                [respuesta.body.transferId]
            );

        assert.equal(
            fila.rows[0].direction,
            "UPLOAD"
        );

        assert.equal(
            fila.rows[0].file_name,
            "informe final.txt"
        );

        assert.equal(
            fila.rows[0].file_path,
            "C:\\temp\\informe final.txt"
        );

    }
);

test(
    "un id de servidor invalido no llega a la base",
    async () => {

        const respuesta =
            await autorizado(
                request(app)
                    .post(
                        "/api/transfers/abc/download"
                    )
                    .set(
                        "x-admin-session",
                        adminToken
                    )
            ).send({
                filePath:
                    "/tmp/a.txt"
            });

        assert.equal(
            respuesta.status,
            400
        );

    }
);

test(
    "el stream exige sesion y devuelve 404 si la transferencia no existe",
    async () => {

        const inexistente =
            "00000000-0000-4000-8000-000000000002";

        const sinSesion =
            await autorizado(
                request(app)
                    .get(
                        `/api/transfers/download/${inexistente}`
                    )
            );

        assert.equal(
            sinSesion.status,
            401
        );

        const conSesion =
            await autorizado(
                request(app)
                    .get(
                        `/api/transfers/download/${inexistente}`
                    )
                    .set(
                        "x-admin-session",
                        adminToken
                    )
            );

        assert.equal(
            conSesion.status,
            404
        );

        assert.equal(
            conSesion.body.success,
            false
        );

    }
);

test(
    "el stream rechaza una sesion administrativa invalida",
    async () => {

        const transfer =
            await crearTransferencia(
                "download",
                {
                    filePath:
                        "/tmp/privado.txt"
                }
            );

        const respuesta =
            await autorizado(
                request(app)
                    .get(
                        `/api/transfers/download/${transfer.body.transferId}`
                    )
                    .set(
                        "x-admin-session",
                        "0".repeat(64)
                    )
            );

        assert.equal(
            respuesta.status,
            401
        );

    }
);
