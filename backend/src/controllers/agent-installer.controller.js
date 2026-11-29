const agentInstallerService =
    require(
        "../services/agent-installer.service"
    );

function downloadInstaller(
    req,
    res
) {

    const contenido =
        agentInstallerService
            .leerInstalador();

    if (!contenido) {

        return res.status(503).json({
            success: false,
            message:
                "Todavia no hay un instalador publicado"
        });

    }

    res.setHeader(
        "Content-Type",
        "text/x-shellscript; charset=utf-8"
    );

    /**
     * El script se regenera con cada publicacion. Guardarlo en
     * cache haria que un servidor nuevo se instalara con una
     * version vieja durante horas.
     */
    res.setHeader(
        "Cache-Control",
        "no-store"
    );

    res.setHeader(
        "Content-Disposition",
        'inline; filename="install.sh"'
    );

    return res.send(contenido);

}

function getBootstrap(
    req,
    res
) {

    try {

        const release =
            agentInstallerService
                .ultimaVersion();

        if (!release) {

            return res.status(503).json({
                success: false,
                message:
                    "Todavia no hay una version del agente publicada"
            });

        }

        res.setHeader(
            "Cache-Control",
            "no-store"
        );

        return res.json({
            success: true,
            release: {
                ...release,
                url:
                    `/api/agent/releases/${release.file}`
            }
        });

    } catch (error) {

        return res
            .status(error.statusCode || 500)
            .json({
                success: false,
                message: error.statusCode
                    ? error.message
                    : "Error interno del servidor"
            });

    }

}

module.exports = {
    downloadInstaller,
    getBootstrap
};
