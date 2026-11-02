const express = require("express");

const router = express.Router();

const {
    authenticate
} = require("../middlewares/auth.middleware");

const {
    validateCreateWindow
} = require(
    "../validators/maintenance.validator"
);

const {
    listWindows,
    createWindow,
    deleteWindow
} = require(
    "../controllers/maintenance.controller"
);

/**
 * Se monta en /api/server. El :id y el :windowId se validan en
 * el controlador: el middleware global de parametros solo
 * conoce las rutas declaradas antes de este router.
 */
router.get(
    "/:id/maintenance-windows",
    authenticate,
    listWindows
);

router.post(
    "/:id/maintenance-windows",
    authenticate,
    validateCreateWindow,
    createWindow
);

router.delete(
    "/:id/maintenance-windows/:windowId",
    authenticate,
    deleteWindow
);

module.exports = router;
