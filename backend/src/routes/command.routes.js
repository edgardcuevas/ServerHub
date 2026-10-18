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