const pool = require("../config/db");

/**
 * Estado del pool: total, idle y waiting. Un waiting alto con
 * total al maximo significa backend saturado aunque responda.
 */
function poolStatus() {

    return {
        total: pool.totalCount,
        idle: pool.idleCount,
        waiting: pool.waitingCount
    };

}

async function getHealth(req, res) {

    try {

        await pool.query("SELECT 1");

        res.json({
            success: true,
            status: "ok",
            database: "connected",
            pool: poolStatus()
        });

    } catch (error) {

        /**
         * 503 y no 500: un 200 con la base muerta haria que
         * el orquestador lo diera por sano.
         */
        res.status(503).json({
            success: false,
            status: "error",
            database: "disconnected",
            pool: poolStatus()
        });

    }

}

module.exports = {
    getHealth
};
