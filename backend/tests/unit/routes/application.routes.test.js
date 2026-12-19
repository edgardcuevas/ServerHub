/**
 * Regresion: el router de aplicaciones se monta en
 * /api/server/:id/apps, asi que necesita mergeParams para recibir
 * el :id del padre.
 *
 * Sin mergeParams, req.params.id era undefined dentro del router:
 * requireAdminSession no encontraba la sesion administrativa
 * (401 en TODA la API de apps) y el controlador no tenia serverId.
 * Se detecto ejecutando las pruebas reales contra la API.
 */

const test =
    require("node:test");

const assert =
    require("node:assert/strict");

const router =
    require(
        "../../../src/routes/application.routes"
    );

test(
    "el router de apps conserva los parametros del montaje",
    () => {

        assert.equal(
            router.mergeParams,
            true
        );

    }
);
