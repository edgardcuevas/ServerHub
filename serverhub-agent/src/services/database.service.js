const fs = require("fs");
const path = require("path");
const {
    ejecutarConProgreso
} = require("../utils/exec.util");

const DATABASE_ROOT =
    "/var/lib/serverhub/databases";
const BACKUP_ROOT =
    path.join(DATABASE_ROOT, "backups");
const SECRET_ROOT =
    path.join(DATABASE_ROOT, "secrets");
const SUPPORTED_VERSIONS =
    new Set(["16", "17"]);

function assertId(value, label) {
    if (
        !Number.isSafeInteger(value) ||
        value < 1
    ) {
        throw new Error(
            `${label} no válido`
        );
    }
}

function assertName(value, label) {
    if (
        typeof value !== "string" ||
        !/^[a-z][a-z0-9_]{0,62}$/.test(value)
    ) {
        throw new Error(
            `${label} no válido`
        );
    }
}

function assertMemoryLimit(value) {
    if (
        typeof value !== "string" ||
        !/^[1-9]\d{2,4}(?:m|g)$/i.test(value)
    ) {
        throw new Error(
            "El límite de memoria no es válido"
        );
    }
}

function assertVersion(value) {
    if (!SUPPORTED_VERSIONS.has(value)) {
        throw new Error(
            "La versión de PostgreSQL no está admitida"
        );
    }
}

function assertLinux(dependencies) {
    if (
        (dependencies.platform || process.platform) !== "linux"
    ) {
        throw new Error(
            "Las bases de datos gestionadas solo están disponibles en Linux"
        );
    }
}

function identifiers(databaseId, directories = {}) {
    assertId(databaseId, "Identificador de base de datos");
    const secretRoot =
        directories.secretRoot || SECRET_ROOT;
    const backupRoot =
        directories.backupRoot || BACKUP_ROOT;
    return {
        containerName:
            `serverhub-db-${databaseId}`,
        networkName:
            `serverhub-db-${databaseId}`,
        volumeName:
            `serverhub-db-${databaseId}`,
        databaseName:
            `serverhub_${databaseId}`,
        databaseUser:
            `shdb_${databaseId}`,
        secretPath:
            path.join(
                secretRoot,
                `instance-${databaseId}.secret`
            ),
        backupDirectory:
            path.join(
                backupRoot,
                `instance-${databaseId}`
            )
    };
}

function backupFile(databaseId, backupId, directories) {
    assertId(backupId, "Identificador del backup");
    const names = identifiers(databaseId, directories);
    return {
        directory: names.backupDirectory,
        fileName: `backup-${backupId}.dump`,
        filePath: path.join(
            names.backupDirectory,
            `backup-${backupId}.dump`
        )
    };
}

async function docker(args, reportEvent, dependencies = {}) {
    const execute =
        dependencies.execute ||
        ejecutarConProgreso;
    return execute({
        comando: "docker",
        args,
        timeoutMs:
            dependencies.timeoutMs ||
            30 * 60 * 1000,
        onLine: (stream, line) =>
            reportEvent?.(stream, line)
    });
}

async function dockerResourceExists(
    type,
    name,
    reportEvent,
    dependencies
) {
    try {
        await docker(
            [type, "inspect", name],
            reportEvent,
            dependencies
        );
        return true;
    } catch (error) {
        if (error.exitCode === 1) {
            return false;
        }
        throw error;
    }
}

async function ensureSecretFile(
    filePath,
    password,
    dependencies = {}
) {
    const fileSystem =
        dependencies.fs || fs;
    const directory =
        path.dirname(filePath);

    fileSystem.mkdirSync(
        directory,
        {
            recursive: true,
            mode: 0o700
        }
    );
    fileSystem.chmodSync(directory, 0o700);

    if (fileSystem.existsSync(filePath)) {
        const existing =
            fileSystem.readFileSync(
                filePath,
                "utf8"
            );
        if (existing !== password) {
            throw new Error(
                "El secreto guardado no coincide; no se modificó la instancia"
            );
        }
        return;
    }

    fileSystem.writeFileSync(
        filePath,
        password,
        {
            encoding: "utf8",
            mode: 0o600,
            flag: "wx"
        }
    );
    fileSystem.chmodSync(filePath, 0o600);
}

async function waitUntilReady(
    names,
    reportEvent,
    dependencies = {}
) {
    const wait =
        dependencies.wait ||
        (ms => new Promise(resolve =>
            setTimeout(resolve, ms)
        ));
    const deadline =
        Date.now() +
        (dependencies.readyTimeoutMs || 90_000);

    while (Date.now() < deadline) {
        try {
            await docker(
                [
                    "exec",
                    names.containerName,
                    "pg_isready",
                    "-U",
                    names.databaseUser,
                    "-d",
                    names.databaseName
                ],
                reportEvent,
                dependencies
            );
            return;
        } catch (error) {
            if (error.exitCode !== 1) {
                throw error;
            }
        }
        await wait(1000);
    }

    throw new Error(
        "PostgreSQL no quedó listo dentro de 90 segundos"
    );
}

async function createDatabase(
    payload,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    assertVersion(payload.version);
    assertMemoryLimit(payload.memoryLimit);
    assertName(payload.databaseName, "Nombre de base de datos");
    assertName(payload.databaseUser, "Usuario de base de datos");
    if (
        typeof payload.password !== "string" ||
        payload.password.length < 32 ||
        !/^[A-Za-z0-9_-]+$/.test(payload.password)
    ) {
        throw new Error(
            "La contraseña de PostgreSQL no cumple el formato generado por ServerHub"
        );
    }

    const names =
        identifiers(payload.databaseId, dependencies.paths);
    const fileSystem =
        dependencies.fs || fs;

    await ensureSecretFile(
        names.secretPath,
        payload.password,
        dependencies
    );

    if (
        !await dockerResourceExists(
            "network",
            names.networkName,
            reportEvent,
            dependencies
        )
    ) {
        reportEvent?.(
            "stdout",
            "Creando red privada para PostgreSQL"
        );
        await docker(
            [
                "network",
                "create",
                "--internal",
                "--label",
                "com.serverhub.managed=true",
                names.networkName
            ],
            reportEvent,
            dependencies
        );
    } else {
        const network = await docker(
            [
                "network",
                "inspect",
                "--format",
                "{{.Internal}}",
                names.networkName
            ],
            reportEvent,
            dependencies
        );
        if (network.stdout.trim() !== "true") {
            throw new Error(
                "La red existente de PostgreSQL no es interna; no se modificó"
            );
        }
    }

    if (
        !await dockerResourceExists(
            "volume",
            names.volumeName,
            reportEvent,
            dependencies
        )
    ) {
        await docker(
            [
                "volume",
                "create",
                "--label",
                "com.serverhub.managed=true",
                names.volumeName
            ],
            reportEvent,
            dependencies
        );
    } else {
        const volume = await docker(
            [
                "volume",
                "inspect",
                "--format",
                '{{index .Labels "com.serverhub.managed"}}',
                names.volumeName
            ],
            reportEvent,
            dependencies
        );
        if (volume.stdout.trim() !== "true") {
            throw new Error(
                "El volumen existente con nombre reservado no está gestionado por ServerHub"
            );
        }
    }

    if (
        await dockerResourceExists(
            "container",
            names.containerName,
            reportEvent,
            dependencies
        )
    ) {
        const label = await docker(
            [
                "inspect",
                "--format",
                '{{index .Config.Labels "com.serverhub.managed"}}',
                names.containerName
            ],
            reportEvent,
            dependencies
        );
        if (label.stdout.trim() !== "true") {
            throw new Error(
                "Ya existe un contenedor con el nombre reservado para esta base y no está gestionado por ServerHub"
            );
        }
        await waitUntilReady(
            {
                ...names,
                databaseUser: payload.databaseUser,
                databaseName: payload.databaseName
            },
            reportEvent,
            dependencies
        );
        return {
            databaseId: payload.databaseId,
            status: "RUNNING",
            containerName: names.containerName,
            networkName: names.networkName,
            volumeName: names.volumeName
        };
    }

    reportEvent?.(
        "stdout",
        `Descargando PostgreSQL ${payload.version}`
    );
    await docker(
        ["pull", `postgres:${payload.version}-alpine`],
        reportEvent,
        dependencies
    );

    const secretInContainer =
        "/run/secrets/serverhub-postgres-password";
    await docker(
        [
            "run",
            "-d",
            "--name",
            names.containerName,
            "--label",
            "com.serverhub.managed=true",
            "--restart",
            "unless-stopped",
            "--memory",
            payload.memoryLimit,
            "--network",
            names.networkName,
            "--network-alias",
            `db-${payload.databaseId}`,
            "--mount",
            `type=volume,src=${names.volumeName},dst=/var/lib/postgresql/data`,
            "--volume",
            `${names.secretPath}:${secretInContainer}:ro,Z`,
            "--health-cmd",
            `pg_isready -U ${payload.databaseUser} -d ${payload.databaseName}`,
            "--health-interval=10s",
            "--health-timeout=5s",
            "--health-retries=6",
            "-e",
            `POSTGRES_DB=${payload.databaseName}`,
            "-e",
            `POSTGRES_USER=${payload.databaseUser}`,
            "-e",
            "POSTGRES_PASSWORD_FILE=/run/secrets/serverhub-postgres-password",
            `postgres:${payload.version}-alpine`
        ],
        reportEvent,
        dependencies
    );

    await waitUntilReady(
        {
            ...names,
            databaseUser: payload.databaseUser,
            databaseName: payload.databaseName
        },
        reportEvent,
        dependencies
    );

    reportEvent?.(
        "stdout",
        "PostgreSQL quedó listo; no se publicó ningún puerto del host"
    );

    return {
        databaseId: payload.databaseId,
        status: "RUNNING",
        containerName: names.containerName,
        networkName: names.networkName,
        volumeName: names.volumeName
    };
}

async function databaseAction(
    payload,
    commandType,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    const names =
        identifiers(payload.databaseId, dependencies.paths);
    const operations = {
        DB_START: "start",
        DB_STOP: "stop",
        DB_RESTART: "restart"
    };
    const operation =
        operations[commandType];

    if (!operation) {
        throw new Error(
            "Acción de base de datos no válida"
        );
    }

    await docker(
        [operation, names.containerName],
        reportEvent,
        dependencies
    );
    if (commandType !== "DB_STOP") {
        await waitUntilReady(
            {
                ...names,
                databaseUser: payload.databaseUser,
                databaseName: payload.databaseName
            },
            reportEvent,
            dependencies
        );
    }

    return {
        databaseId: payload.databaseId,
        status:
            commandType === "DB_STOP"
                ? "STOPPED"
                : "RUNNING"
    };
}

async function removeDatabase(
    payload,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    if (payload.confirmDelete !== true) {
        throw new Error(
            "La eliminación requiere confirmación explícita"
        );
    }
    const names =
        identifiers(payload.databaseId, dependencies.paths);
    const fileSystem =
        dependencies.fs || fs;

    if (
        await dockerResourceExists(
            "network",
            names.networkName,
            reportEvent,
            dependencies
        )
    ) {
        const network = await docker(
            [
                "network",
                "inspect",
                "--format",
                "{{json .Containers}}",
                names.networkName
            ],
            reportEvent,
            dependencies
        );
        let endpoints;
        try {
            endpoints = JSON.parse(network.stdout.trim() || "{}");
        } catch {
            throw new Error(
                "No se pudieron verificar los contenedores conectados a la red privada"
            );
        }
        const connectedContainers =
            Object.values(endpoints || {});
        if (
            connectedContainers.some(
                endpoint =>
                    endpoint.Name !== names.containerName
            )
        ) {
            throw new Error(
                "Hay aplicaciones conectadas a esta base; desconéctalas antes de eliminarla"
            );
        }
    }

    if (
        await dockerResourceExists(
            "container",
            names.containerName,
            reportEvent,
            dependencies
        )
    ) {
        await docker(
            ["rm", "-f", names.containerName],
            reportEvent,
            dependencies
        );
    }
    if (
        await dockerResourceExists(
            "volume",
            names.volumeName,
            reportEvent,
            dependencies
        )
    ) {
        await docker(
            ["volume", "rm", names.volumeName],
            reportEvent,
            dependencies
        );
    }
    if (
        await dockerResourceExists(
            "network",
            names.networkName,
            reportEvent,
            dependencies
        )
    ) {
        await docker(
            ["network", "rm", names.networkName],
            reportEvent,
            dependencies
        );
    }
    if (fileSystem.existsSync(names.secretPath)) {
        fileSystem.unlinkSync(names.secretPath);
    }
    if (fileSystem.existsSync(names.backupDirectory)) {
        fileSystem.rmSync(
            names.backupDirectory,
            {
                recursive: true,
                force: false
            }
        );
    }

    return {
        databaseId: payload.databaseId,
        status: "DELETED",
        dataDeleted: true
    };
}

async function backupDatabase(
    payload,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    const names =
        identifiers(payload.databaseId, dependencies.paths);
    const backup =
        backupFile(
            payload.databaseId,
            payload.backupId,
            dependencies.paths
        );
    const fileSystem =
        dependencies.fs || fs;
    const inContainer =
        `/tmp/serverhub-backup-${payload.backupId}.dump`;
    let backupError;

    fileSystem.mkdirSync(
        backup.directory,
        {
            recursive: true,
            mode: 0o700
        }
    );
    fileSystem.chmodSync(backup.directory, 0o700);

    reportEvent?.(
        "stdout",
        "Generando backup lógico de PostgreSQL"
    );
    try {
        await docker(
            [
                "exec",
                names.containerName,
                "pg_dump",
                "-U",
                payload.databaseUser,
                "-d",
                payload.databaseName,
                "-Fc",
                "-f",
                inContainer
            ],
            reportEvent,
            dependencies
        );
        await docker(
            [
                "cp",
                `${names.containerName}:${inContainer}`,
                backup.filePath
            ],
            reportEvent,
            dependencies
        );
    } catch (error) {
        backupError = error;
    } finally {
        try {
            await docker(
                [
                    "exec",
                    names.containerName,
                    "rm",
                    "-f",
                    inContainer
                ],
                reportEvent,
                dependencies
            );
        } catch (cleanupError) {
            if (backupError) {
                backupError.message =
                    `${backupError.message}; no se pudo limpiar el archivo temporal de backup: ${cleanupError.message}`;
            } else {
                backupError = cleanupError;
            }
        }
    }

    if (backupError) {
        throw backupError;
    }
    fileSystem.chmodSync(backup.filePath, 0o600);
    const stat =
        fileSystem.statSync(backup.filePath);

    return {
        databaseId: payload.databaseId,
        backupId: payload.backupId,
        fileName: backup.fileName,
        filePath: backup.filePath,
        sizeBytes: stat.size,
        status: "COMPLETED"
    };
}

async function restoreDatabase(
    payload,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    if (payload.confirmRestore !== true) {
        throw new Error(
            "La restauración requiere confirmación explícita"
        );
    }

    const names =
        identifiers(payload.databaseId, dependencies.paths);
    const backup =
        backupFile(
            payload.databaseId,
            payload.backupId,
            dependencies.paths
        );
    const fileSystem =
        dependencies.fs || fs;

    assertId(
        payload.safetyBackupId,
        "Identificador del backup previo a restauración"
    );
    if (!fileSystem.existsSync(backup.filePath)) {
        throw new Error(
            "No se encontró el archivo de backup en el servidor"
        );
    }

    const stageName =
        `serverhub_restore_${payload.backupId}`;
    const oldName =
        `serverhub_old_${payload.databaseId}_${payload.backupId}`;
    const inContainer =
        `/tmp/serverhub-restore-${payload.backupId}.dump`;
    const quoteIdentifier =
        identifier => `"${identifier.replace(/"/g, '""')}"`;

    const safetyBackup = await backupDatabase(
        {
            ...payload,
            backupId: payload.safetyBackupId
        },
        reportEvent,
        dependencies
    );
    reportEvent?.(
        "stdout",
        "El backup previo quedó guardado; restaurando en una base temporal"
    );
    try {
        await docker(
            [
                "cp",
                backup.filePath,
                `${names.containerName}:${inContainer}`
            ],
            reportEvent,
            dependencies
        );
        await docker(
            [
                "exec",
                names.containerName,
                "createdb",
                "-U",
                payload.databaseUser,
                "-O",
                payload.databaseUser,
                stageName
            ],
            reportEvent,
            dependencies
        );
        await docker(
            [
                "exec",
                names.containerName,
                "pg_restore",
                "--no-owner",
                "--role",
                payload.databaseUser,
                "-U",
                payload.databaseUser,
                "-d",
                stageName,
                inContainer
            ],
            reportEvent,
            dependencies
        );
        await docker(
            [
                "exec",
                names.containerName,
                "psql",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                payload.databaseUser,
                "-d",
                "postgres",
                "-c",
                `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${payload.databaseName}' AND pid <> pg_backend_pid()`
            ],
            reportEvent,
            dependencies
        );
        await docker(
            [
                "exec",
                names.containerName,
                "psql",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                payload.databaseUser,
                "-d",
                "postgres",
                "-c",
                `ALTER DATABASE ${quoteIdentifier(payload.databaseName)} RENAME TO ${quoteIdentifier(oldName)}`
            ],
            reportEvent,
            dependencies
        );
        try {
            await docker(
                [
                    "exec",
                    names.containerName,
                    "psql",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-U",
                    payload.databaseUser,
                    "-d",
                    "postgres",
                    "-c",
                    `ALTER DATABASE ${quoteIdentifier(stageName)} RENAME TO ${quoteIdentifier(payload.databaseName)}`
                ],
                reportEvent,
                dependencies
            );
        } catch (error) {
            await docker(
                [
                    "exec",
                    names.containerName,
                    "psql",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-U",
                    payload.databaseUser,
                    "-d",
                    "postgres",
                    "-c",
                    `ALTER DATABASE ${quoteIdentifier(oldName)} RENAME TO ${quoteIdentifier(payload.databaseName)}`
                ],
                reportEvent,
                dependencies
            );
            throw error;
        }
        await docker(
            [
                "exec",
                names.containerName,
                "dropdb",
                "-U",
                payload.databaseUser,
                oldName
            ],
            reportEvent,
            dependencies
        );
    } catch (error) {
        try {
            await docker(
                [
                    "exec",
                    names.containerName,
                    "dropdb",
                    "--if-exists",
                    "-U",
                    payload.databaseUser,
                    stageName
                ],
                reportEvent,
                dependencies
            );
        } catch {
            reportEvent?.(
                "stderr",
                "No se pudo limpiar la base temporal; revisa el estado antes de reintentar"
            );
        }
        error.safetyBackup = safetyBackup;
        throw error;
    } finally {
        try {
            await docker(
                [
                    "exec",
                    names.containerName,
                    "rm",
                    "-f",
                    inContainer
                ],
                reportEvent,
                dependencies
            );
        } catch {
            reportEvent?.(
                "stderr",
                "No se pudo eliminar el archivo temporal de restauración"
            );
        }
    }

    return {
        databaseId: payload.databaseId,
        backupId: payload.backupId,
        status: "RUNNING",
        restored: true,
        safetyBackup
    };
}

async function connectApplication(
    payload,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    const names =
        identifiers(payload.databaseId, dependencies.paths);
    assertId(
        payload.applicationId,
        "Identificador de aplicación"
    );
    if (
        typeof payload.containerName !== "string" ||
        !/^serverhub-[a-zA-Z0-9][a-zA-Z0-9_.-]{0,180}$/.test(
            payload.containerName
        )
    ) {
        throw new Error(
            "Nombre de contenedor de aplicación no válido"
        );
    }

    const result =
        await docker(
            [
                "inspect",
                "--format",
                "{{json .NetworkSettings.Networks}}",
                payload.containerName
            ],
            reportEvent,
            dependencies
        );
    let networks;
    try {
        networks = JSON.parse(result.stdout.trim());
    } catch {
        throw new Error(
            "No se pudo verificar la red de la aplicación"
        );
    }
    if (networks[names.networkName]) {
        return {
            databaseId: payload.databaseId,
            applicationId: payload.applicationId,
            connected: true
        };
    }

    await docker(
        [
            "network",
            "connect",
            names.networkName,
            payload.containerName
        ],
        reportEvent,
        dependencies
    );

    return {
        databaseId: payload.databaseId,
        applicationId: payload.applicationId,
        connected: true
    };
}

async function disconnectApplication(
    payload,
    reportEvent,
    dependencies = {}
) {
    assertLinux(dependencies);
    const names =
        identifiers(payload.databaseId, dependencies.paths);
    assertId(
        payload.applicationId,
        "Identificador de aplicación"
    );

    const result =
        await docker(
            [
                "inspect",
                "--format",
                "{{json .NetworkSettings.Networks}}",
                payload.containerName
            ],
            reportEvent,
            dependencies
        );
    let networks;
    try {
        networks = JSON.parse(result.stdout.trim());
    } catch {
        throw new Error(
            "No se pudo verificar la red de la aplicación"
        );
    }
    if (!networks[names.networkName]) {
        return {
            databaseId: payload.databaseId,
            applicationId: payload.applicationId,
            connected: false
        };
    }

    await docker(
        [
            "network",
            "disconnect",
            names.networkName,
            payload.containerName
        ],
        reportEvent,
        dependencies
    );

    return {
        databaseId: payload.databaseId,
        applicationId: payload.applicationId,
        connected: false
    };
}

module.exports = {
    createDatabase,
    databaseAction,
    removeDatabase,
    backupDatabase,
    restoreDatabase,
    connectApplication,
    disconnectApplication,
    identifiers,
    backupFile,
    assertMemoryLimit,
    assertVersion,
    assertLinux,
    SUPPORTED_VERSIONS
};
