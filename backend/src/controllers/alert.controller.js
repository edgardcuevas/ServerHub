const alertService =
    require("../services/alert.service");

async function getAlerts(
    req,
    res
) {

    try {

        const {
            alerts,
            nextCursor
        } =
            await alertService.getAlerts(
                req.user.id,
                req.query
            );

        res.json({
            success: true,
            alerts,
            nextCursor
        });

    } catch (error) {

        res.status(
            error.statusCode || 500
        ).json({
            success: false,
            message: error.message
        });

    }

}

async function getActiveAlerts(
    req,
    res
) {

    try {

        const {
            alerts,
            nextCursor
        } =
            await alertService.getActiveAlerts(
                req.user.id,
                req.query
            );

        res.json({
            success: true,
            alerts,
            nextCursor
        });

    } catch (error) {

        res.status(
            error.statusCode || 500
        ).json({
            success: false,
            message: error.message
        });

    }

}

module.exports = {
    getAlerts,
    getActiveAlerts
};