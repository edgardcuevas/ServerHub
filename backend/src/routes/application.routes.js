const express =
    require("express");
const router =
    express.Router();

const {
    authenticate
} = require(
    "../middlewares/auth.middleware"
);
const {
    requireAdminSession
} = require(
    "../middlewares/admin-session.middleware"
);
const {
    validateIdParams
} = require(
    "../middlewares/validate-params.middleware"
);
const {
    listApplications,
    createApplication,
    deployApplication,
    createZipUpload,
    applicationAction,
    getDeployments
} = require(
    "../controllers/application.controller"
);

router.use(validateIdParams());

router.get(
    "/",
    authenticate,
    requireAdminSession,
    listApplications
);

router.post(
    "/",
    authenticate,
    requireAdminSession,
    createApplication
);

router.post(
    "/:applicationId/deploy",
    authenticate,
    requireAdminSession,
    deployApplication
);

router.post(
    "/:applicationId/zip-upload",
    authenticate,
    requireAdminSession,
    createZipUpload
);

router.put(
    "/:applicationId/domain",
    authenticate,
    requireAdminSession,
    setApplicationDomain
);

router.put(
    "/:applicationId/domain",
    authenticate,
    requireAdminSession,
    setApplicationDomain
);

router.post(
    "/:applicationId/actions/:action",
    authenticate,
    requireAdminSession,
    applicationAction
);

router.get(
    "/:applicationId/deployments",
    authenticate,
    requireAdminSession,
    getDeployments
);

module.exports = router;
