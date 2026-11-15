/**
 * Contrato HTTP del confinamiento de rutas.
 *
 * El middleware se probó en unitarias, pero aquí se fija el orden
 * real de la cadena: autenticación, sesión administrativa, rechazo
 * de traversal y llegada al controlador con una ruta válida.
 *
 * Cubre las ocho rutas de `files/*` y las dos de transferencias.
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
    createTestUser,
    createTestServer,
    createTestAgent,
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

const RUTAS = [
    {
        nombre: "browse",
        url: id => `/api/server/${id}/files/browse`,
        body: { rootPath: "/srv/../etc" },
        valido: { rootPath: "/srv/datos" }
    },
    {
        nombre: "search",
        url: id => `/api/server/${id}/files/search`,
        body: {
            rootPath: "/srv/../etc",
            query: "notas"
        },
        valido: {
            rootPath: "/srv/datos",
            query: "notas"
        }
    },
    {
        nombre: "download",
        url: id => `/api/server/${id}/files/download`,
        body: { path: "/srv/../etc/passwd" },
        valido: { path: "/srv/datos/notas.txt" }
    },
    {
        nombre: "upload",
        url: id => `/api/server/${id}/files/upload`,
        body: {
            path: "/srv/../etc/passwd",
            content: "x"
        },
        valido: {
            path: "/srv/datos/notas.txt",
            content: "x"
        }
    },
    {
        nombre: "create-folder",
        url: id => `/api/server/${id}/files/create-folder`,
        body: { path: "/srv/../etc/nueva" },
        valido: { path: "/srv/datos/nueva" }
    },
    {
        nombre: "rename",
        url: id => `/api/server/${id}/files/rename`,
        body: {
            oldPath: "/srv/datos/a.txt",
            newPath: "/srv/../etc/b.txt"
        },
        valido: {
            oldPath: "/srv/datos/a.txt",
            newPath: "/srv/datos/b.txt"
        }
    },
    {
        nombre: "delete",
        url: id => `/api/server/${id}/files/delete`,
        body: { path: "/srv/../etc/passwd" },
        valido: { path: "/srv/datos/notas.txt" }
    },
    {
        nombre: "move",
        url: id => `/api/server/${id}/files/move`,
        body: {
            sourcePath: "/srv/datos/a.txt",
            destinationPath: "/srv/../etc/b.txt"
        },
        valido: {
            sourcePath: "/srv/datos/a.txt",
            destinationPath: "/srv/datos/b.txt"
        }
    },
    {
        nombre: "transfer-download",
        url: id => `/api/transfers/${id}/download`,
        body: { filePath: "/srv/../etc/passwd" },
        valido: { filePath: "/srv/datos/notas.txt" }
    },
    {
        nombre: "transfer-upload",
        url: id => `/api/transfers/${id}/upload`,
        body: { filePath: "/srv/../etc/passwd" },
        valido: { filePath: "/srv/datos/notas.txt" }
    }
];

function autorizado(peticion) {

    return peticion.set(
        "Authorization",
        "Bearer " + token
    );

}

function conSesion(peticion) {

    return autorizado(peticion).set(
        "x-admin-session",
        adminToken
    );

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
        await createTestServer({
            userId: usuario.id
        });

    trackedServerIds.push(
        servidor.id
    );

    await createTestAgent({
        serverId: servidor.id
    });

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
    "sin autenticación las rutas de archivos responden 401",
    async () => {

        for (const ruta of RUTAS) {

            const respuesta =
                await request(app)
                    .post(
                        ruta.url(
                            servidor.id
                        )
                    )
                    .send(ruta.body);

            assert.equal(
                respuesta.status,
                401,
                `${ruta.nombre} debe exigir autenticación`
            );

        }

    }
);

test(
    "sin sesión administrativa las rutas de archivos responden 401",
    async () => {

        for (const ruta of RUTAS) {

            const respuesta =
                await autorizado(
                    request(app)
                        .post(
                            ruta.url(
                                servidor.id
                            )
                        )
                ).send(ruta.body);

            assert.equal(
                respuesta.status,
                401,
                `${ruta.nombre} debe exigir sesión administrativa`
            );

        }

    }
);

test(
    "con sesión administrativa el traversal responde 400 INVALID_PATH",
    async () => {

        for (const ruta of RUTAS) {

            const respuesta =
                await conSesion(
                    request(app)
                        .post(
                            ruta.url(
                                servidor.id
                            )
                        )
                ).send(ruta.body);

            assert.equal(
                respuesta.status,
                400,
                `${ruta.nombre} debe rechazar ..`
            );

            assert.deepEqual(
                respuesta.body,
                {
                    success: false,
                    code: "INVALID_PATH",
                    message: "Ruta no válida"
                },
                `${ruta.nombre} debe usar el contrato de error`
            );

        }

    }
);

test(
    "un NUL en la ruta también responde 400 INVALID_PATH",
    async () => {

        const respuesta =
            await conSesion(
                request(app)
                    .post(
                        `/api/server/${servidor.id}/files/browse`
                    )
            ).send({
                rootPath: "/srv/a\u0000b"
            });

        assert.equal(
            respuesta.status,
            400
        );

        assert.equal(
            respuesta.body.code,
            "INVALID_PATH"
        );

    }
);

test(
    "una ruta válida llega al controlador y crea el comando",
    async () => {

        for (const ruta of RUTAS) {

            const respuesta =
                await conSesion(
                    request(app)
                        .post(
                            ruta.url(
                                servidor.id
                            )
                        )
                ).send(ruta.valido);

            assert.equal(
                respuesta.status,
                201,
                `${ruta.nombre} debe aceptar una ruta válida`
            );

            assert.equal(
                respuesta.body.success,
                true
            );

            if (
                ruta.nombre.startsWith(
                    "transfer-"
                )
            ) {

                assert.equal(
                    typeof respuesta.body
                        .transferId,
                    "string"
                );

            } else {

                assert.equal(
                    typeof respuesta.body
                        .command.id,
                    "number"
                );

            }

        }

    }
);
