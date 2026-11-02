const express = require("express");

const router = express.Router();

const {
    authenticate
} = require("../middlewares/auth.middleware");

const {
    validateCreateChannel,
    validateUpdateChannel
} = require(
    "../validators/notification-channel.validator"
);

const {
    listChannels,
    getCapabilities,
    createChannel,
    updateChannel,
    deleteChannel,
    testChannel
} = require(
    "../controllers/notification-channel.controller"
);

/**
 * /capabilities va antes que cualquier ruta con :id para que no
 * se interprete como un identificador.
 */
router.get(
    "/capabilities",
    authenticate,
    getCapabilities
);

router.get(
    "/",
    authenticate,
    listChannels
);

router.post(
    "/",
    authenticate,
    validateCreateChannel,
    createChannel
);

router.put(
    "/:id",
    authenticate,
    validateUpdateChannel,
    updateChannel
);

router.delete(
    "/:id",
    authenticate,
    deleteChannel
);

router.post(
    "/:id/test",
    authenticate,
    testChannel
);

module.exports = router;
