const preparationService =
    require(
        "../services/server-preparation.service"
    );

function responderError(
    res,
    error
) {

    return res
        .status(error.statusCode || 500)
        .json({
            success: false,
            message: error.message
        });

}

async function getPreparation(
    req,
    res
) {

    try {

        const estado =
            await preparationService
                .getPreparationState(
                    req.user.id,
                    req.params.id
                );

        return res.json({
            success: true,
            ...estado
        });

    } catch (error) {

        return responderError(res, error);

    }

}

async function startPreparation(
    req,
    res
) {

    try {

        const estado =
            await preparationService
                .startPreparation(
                    req.user.id,
                    req.params.id,
                    {
                        mode: req.body?.mode
                    }
                );

        return res.status(201).json({
            success: true,
            ...estado
        });

    } catch (error) {

        return responderError(res, error);

    }

}

async function retryPreparationStep(
    req,
    res
) {

    try {

        const estado =
            await preparationService
                .retryPreparationStep(
                    req.user.id,
                    req.params.id,
                    req.params.step
                );

        return res.json({
            success: true,
            ...estado
        });

    } catch (error) {

        return responderError(res, error);

    }

}

module.exports = {
    getPreparation,
    startPreparation,
    retryPreparationStep
};
