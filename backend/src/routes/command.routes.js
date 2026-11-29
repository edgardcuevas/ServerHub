const express = require("express");

const router = express.Router();

const {
    authenticate
} = require(
    "../middlewares/auth.middleware"
);

const {
    authenticateAgent
} = require(
    "../middlewares/agent-auth.middleware"
);

const {
    getPendingCommand,
    completeCommand,
    downloadCommandFile,
    getPendingCommands
} = require(
    "../controllers/command.controller"
);

const {
    appendEvents
} = require(
    "../controllers/command-event.controller"
);

const {
    validateIdParams
} = require(
    "../middlewares/validate-params.middleware"
);

router.post(
    "/pending",
    authenticateAgent,
    getPendingCommand
);

router.post(
    "/complete",
    authenticateAgent,
    completeCommand
);

router.post(
    "/:id/events",
    authenticateAgent,
    validateIdParams(),
    appendEvents
);


router.get(
    "/download/:id",
    authenticate,
    validateIdParams(),
    downloadCommandFile
);

router.post(
    "/pending-batch",
    authenticateAgent,
    getPendingCommands
);
module.exports = router;