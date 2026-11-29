const express = require("express");

const router = express.Router();
const {
    authenticate
} = require("../middlewares/auth.middleware");

const {
    requireAdminSession
} = require(
    "../middlewares/admin-session.middleware"
);

const {
    getHealth,
    createServer,
    getServers,
    getServerById,
    updateServer,
    deleteServer,
    getServerMetrics,
    getLatestMetrics,
    getServerAgent,
    decommissionAgent,
    verifyServerPassword,
    listServices,
    browseFiles,
    searchFiles,
    downloadFile,
    uploadFile,
    createFolder,
    renameFile,
    deleteFile,
    moveFile,
    getCommandStatus,
    rebootServer,
    getTechnologyDiscovery
} = require("../controllers/server.controller");

const {
    listProcesses,
    startProcess,
    killProcess,
    getProcessDetails,
    getProcessTree,
    classifyProcess
} = require(
    "../controllers/process.controller"
);

const {
    getServiceDetails,
    startService,
    stopService,
    restartService
} = require(
    "../controllers/service.controller"
);

const {
    validateIdParams
} = require(
    "../middlewares/validate-params.middleware"
);

const {
    validateFilePathInput
} = require(
    "../middlewares/file-path.middleware"
);

const {
    getUpdateState,
    requestUpdate
} = require(
    "../controllers/agent-update.controller"
);

const {
    listEvents
} = require(
    "../controllers/command-event.controller"
);

const {
    getPreparation,
    startPreparation,
    retryPreparationStep
} = require(
    "../controllers/server-preparation.controller"
);

/**
 * Valida los parametros de ruta enteros en TODO este router,
 * con una sola linea en vez de repetirlo en cada una de las
 * veintitantas rutas con :id.
 *
 * Se declara aqui y no en app.js a proposito: /health no lleva
 * :id y no necesita validacion, y esta forma deja la
 * proteccion junto a las rutas que protege.
 */
router.use(
    validateIdParams()
);

router.get("/health", getHealth);

router.post("/", authenticate, createServer);

router.get("/", authenticate, getServers);

router.get(
    "/:id/metrics",
    authenticate,
    getServerMetrics
);

router.get(
    "/:id/latest",
    authenticate,
    getLatestMetrics
);

router.get(
    "/:id/agent",
    authenticate,
    getServerAgent
);

router.get(
    "/:id/agent/update",
    authenticate,
    requireAdminSession,
    getUpdateState
);

router.post(
    "/:id/agent/update",
    authenticate,
    requireAdminSession,
    requestUpdate
);

router.post(
    "/:id/agent/decommission",
    authenticate,
    requireAdminSession,
    decommissionAgent
);

router.get(
    "/:id/preparation",
    authenticate,
    requireAdminSession,
    getPreparation
);

router.post(
    "/:id/preparation",
    authenticate,
    requireAdminSession,
    startPreparation
);

router.post(
    "/:id/preparation/steps/:step/retry",
    authenticate,
    requireAdminSession,
    retryPreparationStep
);

router.get("/:id", authenticate, getServerById);

router.put("/:id", authenticate, updateServer);

router.delete("/:id", authenticate, deleteServer);


router.post(
    "/:id/verify-password",
    authenticate,
    verifyServerPassword
);

router.get(
    "/:id/services",
    authenticate,
    requireAdminSession,
    listServices
);

router.post(
    "/:id/services/details",
    authenticate,
    requireAdminSession,
    getServiceDetails
);

router.post(
    "/:id/services/start",
    authenticate,
    requireAdminSession,
    startService
);

router.post(
    "/:id/services/stop",
    authenticate,
    requireAdminSession,
    stopService
);

router.post(
    "/:id/services/restart",
    authenticate,
    requireAdminSession,
    restartService
);

router.post(
    "/:id/files/browse",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    browseFiles
);

router.post(
    "/:id/files/search",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    searchFiles
);

router.post(
    "/:id/files/download",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    downloadFile
);

router.post(
    "/:id/files/upload",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    uploadFile
);

router.post(
    "/:id/files/create-folder",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    createFolder
);
router.post(
    "/:id/files/rename",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    renameFile
);

router.post(
    "/:id/files/delete",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    deleteFile
);

router.post(
    "/:id/files/move",
    authenticate,
    requireAdminSession,
    validateFilePathInput,
    moveFile
);

router.get(
    "/:id/commands/:commandId",
    authenticate,
    requireAdminSession,
    getCommandStatus
);

router.get(
    "/:id/commands/:commandId/events",
    authenticate,
    requireAdminSession,
    listEvents
);

router.post(
    "/:id/processes/kill",
    authenticate,
    requireAdminSession,
    killProcess
);

router.post(
    "/:id/processes/start",
    authenticate,
    requireAdminSession,
    startProcess
);

router.post(
    "/:id/system/reboot",
    authenticate,
    requireAdminSession,
    rebootServer
);

router.get(
    "/:id/processes",
    authenticate,
    requireAdminSession,
    listProcesses
);

router.post(
    "/:id/processes/details",
    authenticate,
    requireAdminSession,
    getProcessDetails
);

router.get(
    "/:id/processes/tree",
    authenticate,
    requireAdminSession,
    getProcessTree
);


router.get(
    "/:id/technologies/discovery",
    authenticate,
    requireAdminSession,
    getTechnologyDiscovery
);


router.post(
    "/:id/processes/classify",
    authenticate,
    requireAdminSession,
    classifyProcess
);

module.exports = router;