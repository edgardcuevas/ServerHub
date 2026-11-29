const express = require("express");

const {
    downloadInstaller,
    getBootstrap
} = require(
    "../controllers/agent-installer.controller"
);

const router = express.Router();

/**
 * Publicas a proposito: se piden antes de que exista un agente
 * y no hay sesion que autenticar. El comando del instalador no
 * revela nada: lo unico sensible es la clave de registro, que
 * viaja en el comando y no se sirve desde aqui.
 */
router.get(
    "/install.sh",
    downloadInstaller
);

router.get(
    "/bootstrap",
    getBootstrap
);

module.exports = router;
