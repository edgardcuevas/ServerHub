const fs =
    require("fs");
const path =
    require("path");
const os =
    require("os");
const {
    ejecutarConProgreso
} = require(
    "../utils/exec.util"
);

async function docker(args, reportEvent) {
    return ejecutarConProgreso({
        comando: "docker",
        args,
        timeoutMs:
            20 * 60 * 1000,
        onLine:
            (stream, line) =>
                reportEvent?.(
                    stream,
                    line
                )
    });
}

function dockerExists(name) {
    return ejecutarConProgreso({
        comando: "docker",
        args:
            ["container", "inspect", name],
        timeoutMs:
            30 * 1000
    }).then(
        () => true,
        () => false
    );
}

async function waitForContainer(
    name,
    reportEvent
) {
    for (
        let attempt = 0;
        attempt < 30;
        attempt += 1
    ) {
        const result =
            await docker(
                [
                    "inspect",
                    "-f",
                    "{{.State.Running}}",
                    name
                ],
                reportEvent
            ).catch(
                () => null
            );

        if (
            result?.stdout
                ?.trim() === "true"
        ) {
            return;
        }

        await new Promise(
            resolve =>
                setTimeout(
                    resolve,
                    1000
                )
        );
    }

    throw new Error(
        "El contenedor no alcanzó el estado activo"
    );
}

async function deployImage(
    payload,
    reportEvent
) {
    const name =
        payload.containerName;
    const temporary =
        `${name}-next`;

    reportEvent?.(
        "stdout",
        `Descargando ${payload.source}`
    );
    await docker(
        ["pull", payload.source],
        reportEvent
    );

    if (
        await dockerExists(temporary)
    ) {
        await docker(
            ["rm", "-f", temporary],
            reportEvent
        );
    }

    const args =
        [
            "run",
            "-d",
            "--name",
            temporary,
            "--restart",
            payload.restartPolicy ||
                "unless-stopped"
        ];

    if (
        payload.cpuLimit
    ) {
        args.push(
            "--cpus",
            payload.cpuLimit
        );
    }

    if (
        payload.memoryLimit
    ) {
        args.push(
            "--memory",
            payload.memoryLimit
        );
    }

    for (
        const [key, value]
        of Object.entries(
            payload.env || {}
        )
    ) {
        args.push(
            "-e",
            `${key}=${value}`
        );
    }

    for (
        const volume
        of payload.volumes || []
    ) {
        let mount =
            volume.containerPath;

        if (
            volume.volumeName
        ) {
            mount =
                `${volume.volumeName}:${mount}`;
        } else if (
            volume.hostPath
        ) {
            mount =
                `${volume.hostPath}:${mount}`;
        } else {
            continue;
        }

        if (
            volume.readOnly
        ) {
            mount += ":ro";
        }

        args.push(
            "-v",
            mount
        );
    }

    args.push(
        payload.source
    );

    await docker(
        args,
        reportEvent
    );
    await waitForContainer(
        temporary,
        reportEvent
    );

    const hadCurrent =
        await dockerExists(name);
    const previous =
        `${name}-previous`;

    if (
        await dockerExists(previous)
    ) {
        await docker(
            ["rm", "-f", previous],
            reportEvent
        );
    }

    if (hadCurrent) {
        await docker(
            ["rename", name, previous],
            reportEvent
        );
    }

    await docker(
        ["rename", temporary, name],
        reportEvent
    );

    return {
        log:
            `Imagen desplegada: ${payload.source}`,
        previousContainerName:
            hadCurrent
                ? previous
                : null
    };
}

async function deployApplication(
    payload,
    reportEvent
) {
    if (
        payload.sourceType !==
            "IMAGE"
    ) {
        throw new Error(
            "GIT, ZIP y COMPOSE se habilitarán en el siguiente incremento de la fase 4"
        );
    }

    return deployImage(
        payload,
        reportEvent
    );
}

async function runContainerCommand(
    payload,
    commandType,
    reportEvent
) {
    const name =
        payload.containerName;

    if (
        commandType ===
            "APP_LOGS"
    ) {
        const result =
            await docker(
                [
                    "logs",
                    "--tail",
                    "500",
                    name
                ],
                reportEvent
            );
        return {
            log:
                result.stdout
        };
    }

    const dockerAction =
        {
            APP_START:
                "start",
            APP_STOP:
                "stop",
            APP_RESTART:
                "restart",
            APP_REMOVE:
                "rm",
            APP_ROLLBACK:
                "restart"
        }[
            commandType
        ];

    if (
        commandType ===
            "APP_REMOVE"
    ) {
        await docker(
            ["rm", "-f", name],
            reportEvent
        );
        if (
            payload.previousContainerName &&
            await dockerExists(
                payload.previousContainerName
            )
        ) {
            await docker(
                [
                    "rm",
                    "-f",
                    payload.previousContainerName
                ],
                reportEvent
            );
        }
        return {
            log:
                `Contenedor ${name} eliminado`
        };
    }

    if (
        commandType ===
            "APP_ROLLBACK"
    ) {
        const previous =
            payload.previousContainerName;

        if (
            !previous ||
            !(await dockerExists(previous))
        ) {
            throw new Error(
                "No existe un despliegue anterior disponible"
            );
        }

        if (
            await dockerExists(name)
        ) {
            await docker(
                ["rm", "-f", name],
                reportEvent
            );
        }

        await docker(
            ["rename", previous, name],
            reportEvent
        );
        await docker(
            ["start", name],
            reportEvent
        );

        return {
            log:
                "Rollback aplicado"
        };
    }

    await docker(
        [dockerAction, name],
        reportEvent
    );

    return {
        log:
            `${dockerAction} aplicado a ${name}`
    };
}

module.exports = {
    deployApplication,
    runContainerCommand
};
