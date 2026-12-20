const express = require("express");
const router = express.Router({
    mergeParams: true
});
const {
    authenticate
} = require("../middlewares/auth.middleware");
const {
    requireAdminSession
} = require("../middlewares/admin-session.middleware");
const {
    validateIdParams
} = require("../middlewares/validate-params.middleware");
const {
    listDatabases,
    createDatabase,
    databaseAction,
    retryDatabase,
    removeDatabase,
    createBackup,
    listBackups,
    listDatabaseApplications,
    downloadBackup,
    restoreBackup,
    connectApplication,
    disconnectApplication
} = require("../controllers/database.controller");

router.use(validateIdParams());
router.use(authenticate);
router.use(requireAdminSession);

router.get("/", listDatabases);
router.post("/", createDatabase);
router.post("/:databaseId/retry", retryDatabase);
router.delete("/:databaseId", removeDatabase);
router.post("/:databaseId/actions/:action", databaseAction);
router.get("/:databaseId/backups", listBackups);
router.get(
    "/:databaseId/applications",
    listDatabaseApplications
);
router.post("/:databaseId/backups", createBackup);
router.post(
    "/:databaseId/backups/:backupId/download",
    downloadBackup
);
router.post(
    "/:databaseId/backups/:backupId/restore",
    restoreBackup
);
router.post(
    "/:databaseId/applications/:applicationId",
    connectApplication
);
router.delete(
    "/:databaseId/applications/:applicationId",
    disconnectApplication
);

module.exports = router;
