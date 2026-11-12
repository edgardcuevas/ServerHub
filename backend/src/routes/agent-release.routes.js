const express = require("express");

const {
    downloadRelease
} = require(
    "../controllers/agent-update.controller"
);

const router = express.Router();

/**
 * Descarga publica a proposito: el agente no puede fiarse de
 * la autenticacion del backend para saber que instala. La
 * firma Ed25519 del paquete es lo que impide instalar codigo
 * ajeno aunque el backend este comprometido.
 */
router.get("/:file", downloadRelease);

module.exports = router;
