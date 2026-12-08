const applicationService =
    require(
        "../services/application.service"
    );

function responderError(res, error) {
    return res
        .status(error.statusCode || 500)
        .json({
            success: false,
            message: error.message
        });
}

async function listApplications(req, res) {
    try {
        const applications =
            await applicationService
                .listApplications(
                    req.user.id,
                    req.params.id
                );
        return res.json({
            success: true,
            applications
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function createApplication(req, res) {
    try {
        const application =
            await applicationService
                .createApplication(
                    req.user.id,
                    req.params.id,
                    req.body
                );
        return res.status(201).json({
            success: true,
            application
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function deployApplication(req, res) {
    try {
        const result =
            await applicationService
                .deployApplication(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId
                );
        return res.status(201).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function createZipUpload(req, res) {
    try {
        const result =
            await applicationService
                .createApplicationZipUpload(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId,
                    req.body.prepareCommandId
                );
        return res.status(201).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function setApplicationDomain(req, res) {
    try {
        const result =
            await applicationService
                .setApplicationDomain(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId,
                    req.body?.domain
                );
        return res.json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function replaceApplicationEnv(req, res) {
    try {
        const result =
            await applicationService
                .replaceApplicationEnv(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId,
                    req.body?.env
                );
        return res.json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function replaceApplicationVolumes(req, res) {
    try {
        const result =
            await applicationService
                .replaceApplicationVolumes(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId,
                    req.body?.volumes
                );
        return res.json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function applicationAction(req, res) {
    const action =
        req.params.action
            .toUpperCase();
    const types = {
        START: "APP_START",
        STOP: "APP_STOP",
        RESTART: "APP_RESTART",
        ROLLBACK: "APP_ROLLBACK",
        REMOVE: "APP_REMOVE",
        LOGS: "APP_LOGS",
        "DEPLOY-KEY":
            "APP_GENERATE_DEPLOY_KEY",
        "PREPARE-ZIP":
            "APP_PREPARE_ZIP_UPLOAD"
    };
    const commandType =
        types[action];

    if (!commandType) {
        return res.status(400).json({
            success: false,
            message:
                "Acción de aplicación no válida"
        });
    }

    try {
        const result =
            await applicationService
                .sendApplicationCommand(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId,
                    commandType
                );
        return res.status(202).json({
            success: true,
            ...result
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

async function getDeployments(req, res) {
    try {
        const deployments =
            await applicationService
                .getApplicationDeployments(
                    req.user.id,
                    req.params.id,
                    req.params.applicationId
                );
        return res.json({
            success: true,
            deployments
        });
    } catch (error) {
        return responderError(
            res,
            error
        );
    }
}

module.exports = {
    listApplications,
    createApplication,
    deployApplication,
    createZipUpload,
    setApplicationDomain,
    replaceApplicationEnv,
    replaceApplicationVolumes,
    applicationAction,
    getDeployments
};
