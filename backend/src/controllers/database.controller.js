const databaseService =
    require("../services/database.service");

function responderError(res, error) {
    return res
        .status(error.statusCode || 500)
        .json({
            success: false,
            message: error.message
        });
}

async function listDatabases(req, res) {
    try {
        const databases =
            await databaseService.listDatabases(
                req.user.id,
                req.params.id
            );
        return res.json({
            success: true,
            databases
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function createDatabase(req, res) {
    try {
        const result =
            await databaseService.createDatabase(
                req.user.id,
                req.params.id,
                req.body
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function databaseAction(req, res) {
    const action = String(req.params.action || "")
        .toUpperCase();
    try {
        const result =
            await databaseService.sendAction(
                req.user.id,
                req.params.id,
                req.params.databaseId,
                action
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function retryDatabase(req, res) {
    try {
        const result =
            await databaseService.retryCreate(
                req.user.id,
                req.params.id,
                req.params.databaseId
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function removeDatabase(req, res) {
    try {
        const result =
            await databaseService.removeDatabase(
                req.user.id,
                req.params.id,
                req.params.databaseId,
                req.body?.confirmation
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function createBackup(req, res) {
    try {
        const result =
            await databaseService.createBackup(
                req.user.id,
                req.params.id,
                req.params.databaseId
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function listBackups(req, res) {
    try {
        const backups =
            await databaseService.listBackups(
                req.user.id,
                req.params.id,
                req.params.databaseId
            );
        return res.json({
            success: true,
            backups
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function listDatabaseApplications(req, res) {
    try {
        const applications =
            await databaseService.listDatabaseApplications(
                req.user.id,
                req.params.id,
                req.params.databaseId
            );
        return res.json({
            success: true,
            applications
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function downloadBackup(req, res) {
    try {
        const result =
            await databaseService.createBackupDownload(
                req.user.id,
                req.params.id,
                req.params.databaseId,
                req.params.backupId
            );
        return res.status(201).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function restoreBackup(req, res) {
    try {
        const result =
            await databaseService.restoreBackup(
                req.user.id,
                req.params.id,
                req.params.databaseId,
                req.params.backupId,
                req.body?.confirmation
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function connectApplication(req, res) {
    try {
        const result =
            await databaseService.connectApplication(
                req.user.id,
                req.params.id,
                req.params.databaseId,
                req.params.applicationId
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

async function disconnectApplication(req, res) {
    try {
        const result =
            await databaseService.disconnectApplication(
                req.user.id,
                req.params.id,
                req.params.databaseId,
                req.params.applicationId
            );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(res, error);
    }
}

module.exports = {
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
};
