const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser =
    require("cookie-parser");
const {
    TRUST_PROXY
} = require("./config/env");

const logger = require("./utils/logger");

const {
    csrfProtection
} = require(
    "./middlewares/csrf.middleware"
);

const serverRoutes = require("./routes/server.routes");
const authRoutes = require("./routes/auth.routes");
const registrationKeyRoutes =
    require("./routes/registration-key.routes");
const agentRoutes =
    require("./routes/agent.routes");

const agentReleaseRoutes =
    require(
        "./routes/agent-release.routes"
    );

const agentInstallerRoutes =
    require(
        "./routes/agent-installer.routes"
    );
const dashboardRoutes =
    require("./routes/dashboard.routes");
const healthRoutes =
    require("./routes/health.routes");

const alertRoutes =
    require("./routes/alert.routes");

const commandRoutes =
    require("./routes/command.routes");

const adminSessionRoutes =
    require("./routes/admin-session.routes");

    //Download transfer routes
const transferRoutes =
    require(
        "./routes/transfer.routes"
    );

const transferStreamRoutes =
    require(
        "./routes/transfer-stream.routes"
    );

const uploadStreamRoutes =
    require(
        "./routes/upload-stream.routes"
    );

const notificationChannelRoutes =
    require(
        "./routes/notification-channel.routes"
    );

const maintenanceRoutes =
    require(
        "./routes/maintenance.routes"
    );
const applicationRoutes =
    require(
        "./routes/application.routes"
    );
const databaseRoutes =
    require(
        "./routes/database.routes"
    );

const app = express();

app.set(
    "trust proxy",
    TRUST_PROXY
);

/**
 * helmet va primero, antes de CORS y de las rutas, para que sus
 * cabeceras no se puedan quitar.
 *
 * HSTS y upgrade-insecure-requests solo se activan en produccion:
 * son irreversibles. Si HSTS se activase por error en un dominio
 * real de pruebas, el navegador lo recordaria y dejaria de aceptar
 * http aunque el servidor dejara de enviarlo.
 *
 * Que cabecera envia cada una: DOCUMENTACION.md.
 */
const esProduccion =
    process.env.NODE_ENV ===
    "production";

app.use(
    helmet({
        strictTransportSecurity:
            esProduccion
                ? undefined
                : false,
        contentSecurityPolicy: {
            directives: {
                ...helmet.contentSecurityPolicy
                    .getDefaultDirectives(),
                "upgrade-insecure-requests":
                    esProduccion
                        ? []
                        : null
            }
        }
    })
);

app.use(cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true
}));
app.use(
    express.json({
        limit: "25mb"
    })
);

app.use(cookieParser());

app.use(csrfProtection);


app.use("/api/server", serverRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/registration-keys", registrationKeyRoutes);
app.use(
    "/api/agent/releases",
    agentReleaseRoutes
);
app.use(
    "/api/agent",
    agentInstallerRoutes
);
app.use("/api/agent", agentRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/health", healthRoutes);
app.use( "/api/alerts", alertRoutes);
app.use( "/api/agent/commands", commandRoutes);
app.use("/api/server",adminSessionRoutes);
app.use("/api/transfers", transferRoutes);
app.use("/api/transfers/stream", transferStreamRoutes);
app.use("/api/transfers/upload-stream", uploadStreamRoutes);
app.use(
    "/api/notification-channels",
    notificationChannelRoutes
);
app.use("/api/server", maintenanceRoutes);
app.use(
    "/api/server/:id/apps",
    applicationRoutes
);
app.use(
    "/api/server/:id/databases",
    databaseRoutes
);

/**
 * Contrato de error uniforme: siempre JSON, nunca HTML ni
 * stack traces. Las rutas y controladores ya responden JSON;
 * esto cubre rutas inexistentes y errores no controlados
 * (incluido el body JSON mal formado).
 */
app.use((req, res) => {

    return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "Ruta no encontrada"
    });

});

app.use((error, req, res, next) => {

    if (res.headersSent) {
        return next(error);
    }

    if (error.type === "entity.parse.failed") {

        return res.status(400).json({
            success: false,
            code: "INVALID_JSON",
            message: "JSON no válido"
        });

    }

    if (error.type === "entity.too.large") {

        return res.status(413).json({
            success: false,
            code: "PAYLOAD_TOO_LARGE",
            message:
                "Cuerpo de la petición demasiado grande"
        });

    }

    const status =
        error.statusCode ||
        error.status ||
        500;

    if (status >= 500) {

        logger.error(
            "Error no controlado en la API",
            error
        );

        return res.status(status).json({
            success: false,
            code: "INTERNAL_ERROR",
            message:
                "Error interno del servidor"
        });

    }

    return res.status(status).json({
        success: false,
        code: "REQUEST_ERROR",
        message:
            error.message ||
            "Solicitud no válida"
    });

});

module.exports = app;
