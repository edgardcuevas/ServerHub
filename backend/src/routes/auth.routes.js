const express = require("express");
const {
    authenticate
} = require("../middlewares/auth.middleware");

const {
    createAuthRateLimit,
    DEFAULT_LOGIN_LIMIT,
    DEFAULT_REGISTER_LIMIT,
    TOO_MANY_LOGIN_ATTEMPTS,
    TOO_MANY_REGISTER_ATTEMPTS
} = require(
    "../middlewares/auth-rate-limit.middleware"
);

const {
    register,
    login,
    refresh,
    logout,
    csrf,
    profile
} = require("../controllers/auth.controller");

const {
    validateRegister
} = require(
    "../validators/auth.validator"
);

const router = express.Router();

/**
 * Limites distintos porque las dos rutas tienen ritmos
 * distintos de uso legitimo: un login puede fallar un par de
 * veces (el usuario escribe la contrasena mal), mientras que
 * un registro solo ocurre una vez por cuenta.
 */
const loginRateLimit =
    createAuthRateLimit({
        limit: DEFAULT_LOGIN_LIMIT,
        message: TOO_MANY_LOGIN_ATTEMPTS
    });

const registerRateLimit =
    createAuthRateLimit({
        limit: DEFAULT_REGISTER_LIMIT,
        message: TOO_MANY_REGISTER_ATTEMPTS
    });

router.post(
    "/register",
    registerRateLimit,
    validateRegister,
    register
);

router.post(
    "/login",
    loginRateLimit,
    login
);

router.post("/refresh", refresh);

router.post("/logout", logout);

router.get("/csrf", csrf);

router.get("/profile", authenticate, profile);

module.exports = router;