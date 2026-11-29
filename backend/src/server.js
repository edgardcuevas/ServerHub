const app = require("./app");
const { PORT } = require("./config/env");
const pool = require("./config/db");
const logger = require("./utils/logger");
const {
    startMetricsCleanupJob
} = require(
    "./jobs/metrics-cleanup.job"
);

const {
    startAgentOfflineJob
} = require(
    "./jobs/agent-offline.job"
);

const {
    startAdminSessionCleanupJob
} = require(
    "./jobs/admin-session-cleanup.job"
);

const {
    startMetricAlertsJob
} = require(
    "./jobs/metric-alerts.job"
);

const {
    startNotificationsJob
} = require(
    "./jobs/notifications.job"
);

const {
    startAgentUpdateJob
} = require(
    "./jobs/agent-update.job"
);

const {
    startPreparationCleanupJob
} = require(
    "./jobs/preparation-cleanup.job"
);

async function startServer() {
    try {
        // Verificar conexión con PostgreSQL
        await pool.query("SELECT NOW()");

        logger.info("✅ Base de datos conectada");
        startMetricsCleanupJob();
        startAgentOfflineJob();
        startAdminSessionCleanupJob();
        startMetricAlertsJob();
        startNotificationsJob();
        startAgentUpdateJob();
        startPreparationCleanupJob();

        // Iniciar servidor Express
        app.listen(PORT, () => {
            logger.info(`🚀 Servidor iniciado en http://localhost:${PORT}`);
        });

    } catch (error) {
        logger.error(
            "❌ Error conectando a PostgreSQL",
            error
        );

        process.exit(1);
    }
}

startServer();