const pool = require("../config/db");
const commandService =
    require("./command.service");
const {
    encryptValue,
    decryptValue
} = require(
    "../utils/application-secret.util"
);
const {
    createAuditLog
} = require("./audit.service");
const {
    createTransfer
} = require("./file-transfer.service");
const {
    SOURCE_TYPES,
    isValidGitRepositoryUrl,
    isValidPrivateGitRepositoryUrl,
    isValidApplicationZipPath,
    isValidGitBranch,
    isValidApplicationHealthcheck,
    isValidApplicationCompose,
    getFailedApplicationDeploymentStatus
} = require(
    "../utils/application-source.util"
);
const {
    normalizeApplicationDomain
} = require(
    "../utils/application-domain.util"
);
const {
    normalizeIpAddress
} = require(
    "../utils/ip.util"
);
const {
    verifyDomainPointsTo
} = require(
    "./dns-verification.service"
);

const ONLINE_WINDOW_MS =
    2 * 60 * 1000;

function httpError(statusCode, message) {
    const error =
        new Error(message);
    error.statusCode = statusCode;
    return error;
}

async function getOwnedAgent(userId, serverId) {
    const result =
        await pool.query(
            `
            SELECT a.id, a.version, a.last_seen,
                   a.last_seen_ip, s.public_ip
            FROM agents a
            INNER JOIN servers s ON s.id = a.server_id
            WHERE s.id = $1
            AND s.user_id = $2
            `,
            [serverId, userId]
        );
    const agent =
        result.rows[0];

    if (!agent) {
        throw httpError(
            404,
            "Agente no encontrado"
        );
    }

    if (
        !agent.last_seen ||
        Date.now() -
            new Date(agent.last_seen).getTime() >
            ONLINE_WINDOW_MS
    ) {
        throw httpError(
            409,
            "El agente está offline"
        );
    }

    return agent;
}

function getExpectedIps(agent) {
    const publicIp =
        normalizeIpAddress(
            agent.public_ip
        );

    if (publicIp) {
        return [publicIp];
    }

    const lastSeenIp =
        normalizeIpAddress(
            agent.last_seen_ip
        );

    return lastSeenIp ? [lastSeenIp] : [];
}

function parseApplicationDomain(value) {
    if (
        value === undefined ||
        value === null ||
        value === ""
    ) {
        return null;
    }

    const domain =
        normalizeApplicationDomain(value);

    if (!domain) {
        throw httpError(
            400,
            "El dominio no es válido. Usa un nombre como app.ejemplo.com, sin esquema, ruta ni puerto"
        );
    }

    return domain;
}

function dnsErrorMessage(
    domain,
    verification,
    expectedIps
) {
    const expected =
        verification.expected.join(", ") ||
        expectedIps.join(", ");
    const resolved =
        verification.addresses.join(", ");

    if (verification.reason === "NO_ADDRESSES") {
        return `El dominio ${domain} no resuelve a ninguna dirección. Su DNS debe apuntar a ${expected}`;
    }

    if (verification.reason === "DNS_ERROR") {
        return `No se pudo consultar el DNS de ${domain}. Inténtalo de nuevo en unos minutos`;
    }

    return `El dominio ${domain} apunta a ${resolved}, pero este servidor es ${expected}`;
}

async function assertDomainForServer(
    domain,
    agent,
    options = {}
) {
    const expectedIps =
        getExpectedIps(agent);

    if (expectedIps.length === 0) {
        throw httpError(
            409,
            "No se pudo detectar la IP pública del servidor. Conecta el agente o define la IP pública en los ajustes del servidor"
        );
    }

    const verify =
        options.verifyDomain ||
        verifyDomainPointsTo;
    const verification =
        await verify(
            domain,
            expectedIps
        );

    if (!verification.ok) {
        const error = httpError(
            409,
            dnsErrorMessage(
                domain,
                verification,
                expectedIps
            )
        );
        error.details = {
            domain,
            expectedIps,
            resolvedIps:
                verification.addresses
        };
        throw error;
    }

    const conflict =
        await pool.query(
            `
            SELECT application_id
            FROM app_domains
            WHERE lower(domain) = lower($1)
            AND application_id <> $2
            `,
            [
                domain,
                Number(
                    options.excludeApplicationId
                ) || 0
            ]
        );

    if (conflict.rows[0]) {
        throw httpError(
            409,
            `El dominio ${domain} ya está asociado a otra aplicación`
        );
    }
}

function isDomainUniqueViolation(error) {
    return (
        error?.code === "23505" &&
        String(
            error?.constraint || ""
        ).includes("app_domains")
    );
}

function validateName(name) {
    if (
        typeof name !== "string" ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,99}$/.test(
            name
        )
    ) {
        throw httpError(
            400,
            "El nombre debe tener 2-100 caracteres y solo letras, números, '-' o '_'"
        );
    }
}

function validateSource(
    sourceType,
    source,
    branch
) {
    if (!SOURCE_TYPES.has(sourceType)) {
        throw httpError(
            400,
            "La fuente debe ser una imagen Docker, un repositorio público o privado de GitHub, un ZIP o Docker Compose"
        );
    }

    if (
        sourceType === "COMPOSE" &&
        !isValidApplicationCompose(source)
    ) {
        throw httpError(
            400,
            "Docker Compose debe incluir una sección services: y tener un máximo de 64 KiB"
        );
    }

    if (
        sourceType === "IMAGE" &&
        (typeof source !== "string" ||
            source.trim() === "")
    ) {
        throw httpError(
            400,
            "Debes indicar una imagen Docker"
        );
    }

    if (
        sourceType === "GIT" &&
        !isValidGitRepositoryUrl(source)
    ) {
        throw httpError(
            400,
            "El repositorio debe ser una URL HTTPS pública de GitHub sin credenciales"
        );
    }

    if (
        sourceType === "GIT_PRIVATE" &&
        !isValidPrivateGitRepositoryUrl(source)
    ) {
        throw httpError(
            400,
            "El repositorio privado debe usar el formato git@github.com:propietario/repositorio.git"
        );
    }

    if (
        ["GIT", "GIT_PRIVATE"].includes(
            sourceType
        ) &&
        !isValidGitBranch(branch)
    ) {
        throw httpError(
            400,
            "La rama Git no es válida"
        );
    }
}

async function listApplications(userId, serverId) {
    await getOwnedAgent(userId, serverId);
    const result =
        await pool.query(
            `
            SELECT app.*,
                   d.domain,
                   d.status AS domain_status,
                   d.tls_status,
                   d.last_error AS domain_error
            FROM applications app
            LEFT JOIN app_domains d
                ON d.application_id = app.id
            INNER JOIN servers s ON s.id = app.server_id
            WHERE app.server_id = $1
            AND s.user_id = $2
            ORDER BY app.updated_at DESC, app.id DESC
            `,
            [serverId, userId]
        );

    return await Promise.all(
        result.rows.map(async (application) => ({
            ...application,
            env:
                await getEnvPayload(
                    application.id
                ),
            volumes:
                await getVolumePayload(
                    application.id
                )
        }))
    );
}

async function getApplication(userId, serverId, applicationId) {
    const result =
        await pool.query(
            `
            SELECT app.*,
                   d.domain,
                   d.status AS domain_status,
                   d.tls_status,
                   d.last_error AS domain_error
            FROM applications app
            LEFT JOIN app_domains d
                ON d.application_id = app.id
            INNER JOIN servers s ON s.id = app.server_id
            WHERE app.id = $1
            AND app.server_id = $2
            AND s.user_id = $3
            `,
            [applicationId, serverId, userId]
        );

    if (!result.rows[0]) {
        throw httpError(
            404,
            "Aplicación no encontrada"
        );
    }

    return result.rows[0];
}

async function createApplication(
    userId,
    serverId,
    body,
    dependencies = {}
) {
    const agent =
        await getOwnedAgent(
            userId,
            serverId
        );
    const name =
        body.name?.trim();
    const sourceType =
        typeof body.sourceType === "string"
            ? body.sourceType
                .toUpperCase()
            : "IMAGE";
    let source = "";
    if (sourceType === "ZIP") {
        source = "ZIP_UPLOAD_PENDING";
    } else if (typeof body.source === "string") {
        source = body.source.trim();
    }

    validateName(name);
    validateSource(
        sourceType,
        source,
        body.branch
    );

    if (
        !isValidApplicationHealthcheck(
            body.healthcheck
        )
    ) {
        throw httpError(
            400,
            "El healthcheck debe ser texto de hasta 500 caracteres sin saltos de línea ni caracteres nulos"
        );
    }

    const healthcheck =
        typeof body.healthcheck === "string" &&
        body.healthcheck.trim()
            ? body.healthcheck.trim()
            : null;

    const internalPort =
        Number.isInteger(body.internalPort)
            ? body.internalPort
            : null;

    if (
        internalPort !== null &&
        (internalPort < 1 ||
            internalPort > 65535)
    ) {
        throw httpError(
            400,
            "El puerto interno debe estar entre 1 y 65535"
        );
    }

    const domain =
        parseApplicationDomain(
            body.domain
        );

    if (
        domain &&
        internalPort === null
    ) {
        throw httpError(
            400,
            "Define un puerto interno para poder usar un dominio"
        );
    }

    if (domain) {
        await assertDomainForServer(
            domain,
            agent,
            {
                verifyDomain:
                    dependencies.verifyDomain
            }
        );
    }

    const client =
        await pool.connect();

    try {
        await client.query("BEGIN");

        const created =
            await client.query(
                `
                INSERT INTO applications
                (
                    server_id,
                    agent_id,
                    name,
                    source_type,
                    source,
                    branch,
                    image,
                    internal_port,
                    restart_policy,
                    cpu_limit,
                    memory_limit,
                    healthcheck,
                    container_name,
                    created_by
                )
                VALUES
                (
                    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14
                )
                ON CONFLICT (server_id, name)
                DO NOTHING
                RETURNING *
                `,
                [
                    serverId,
                    agent.id,
                    name,
                    sourceType,
                    source,
                    body.branch || null,
                    sourceType === "IMAGE"
                        ? source
                        : null,
                    internalPort,
                    body.restartPolicy ||
                        "unless-stopped",
                    body.cpuLimit || null,
                    body.memoryLimit || null,
                    healthcheck,
                    `serverhub-${name}`,
                    userId
                ]
            );

        if (!created.rows[0]) {
            await client.query("ROLLBACK");
            throw httpError(
                409,
                "Ya existe una aplicación con ese nombre"
            );
        }

        const application =
            created.rows[0];

        if (domain) {
            try {
                await client.query(
                    `
                    INSERT INTO app_domains
                    (
                        application_id,
                        domain,
                        status,
                        tls_status
                    )
                    VALUES ($1,$2,'PENDING','PENDING')
                    `,
                    [
                        application.id,
                        domain
                    ]
                );
            } catch (error) {
                if (isDomainUniqueViolation(error)) {
                    await client.query("ROLLBACK");
                    throw httpError(
                        409,
                        `El dominio ${domain} ya está asociado a otra aplicación`
                    );
                }
                throw error;
            }
        }

        if (
            body.env &&
            typeof body.env === "object"
        ) {
            for (
                const [key, value]
                of Object.entries(body.env)
            ) {
                if (
                    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(
                        key
                    )
                ) {
                    throw httpError(
                        400,
                        `Variable de entorno no válida: ${key}`
                    );
                }
                if (
                    key.startsWith(
                        "SERVERHUB_DATABASE_URL_"
                    )
                ) {
                    throw httpError(
                        400,
                        "El prefijo SERVERHUB_DATABASE_URL_ está reservado para las conexiones gestionadas"
                    );
                }

                const secret =
                    encryptValue(value);

                await client.query(
                    `
                    INSERT INTO env_vars
                    (
                        application_id,
                        key,
                        encrypted_value,
                        iv,
                        auth_tag
                    )
                    VALUES ($1,$2,$3,$4,$5)
                    `,
                    [
                        application.id,
                        key,
                        secret.encryptedValue,
                        secret.iv,
                        secret.authTag
                    ]
                );
            }
        }

        if (
            Array.isArray(body.volumes)
        ) {
            for (
                const volume
                of body.volumes
            ) {
                if (
                    typeof volume.containerPath !==
                        "string" ||
                    volume.containerPath.trim() === ""
                ) {
                    throw httpError(
                        400,
                        "Toda ruta de volumen debe tener containerPath"
                    );
                }

                await client.query(
                    `
                    INSERT INTO app_volumes
                    (
                        application_id,
                        host_path,
                        volume_name,
                        container_path,
                        read_only
                    )
                    VALUES ($1,$2,$3,$4,$5)
                    `,
                    [
                        application.id,
                        volume.hostPath || null,
                        volume.volumeName || null,
                        volume.containerPath,
                        Boolean(volume.readOnly)
                    ]
                );
            }
        }

        await client.query("COMMIT");

        await createAuditLog(
            "APPLICATION_CREATED",
            {
                userId,
                serverId,
                applicationId:
                    application.id,
                name
            }
        );

        return application;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function getEnvPayload(applicationId) {
    const result =
        await pool.query(
            `
            SELECT *
            FROM env_vars
            WHERE application_id = $1
              AND left(key, 23) <> 'SERVERHUB_DATABASE_URL_'
            `,
            [applicationId]
        );

    return Object.fromEntries(
        result.rows.map((row) => [
            row.key,
            decryptValue(row)
        ])
    );
}

async function getDatabaseNetworks(applicationId) {
    const result = await pool.query(
        `
        SELECT db.network_name
        FROM managed_database_app_access access
        INNER JOIN managed_databases db
            ON db.id = access.managed_database_id
        WHERE access.application_id = $1
          AND access.status = 'CONNECTED'
          AND db.status = 'RUNNING'
        ORDER BY db.id
        `,
        [applicationId]
    );
    return result.rows.map(
        row => row.network_name
    );
}

async function getVolumePayload(applicationId) {
    const result =
        await pool.query(
            `
            SELECT *
            FROM app_volumes
            WHERE application_id = $1
            `,
            [applicationId]
        );

    return result.rows.map((row) => ({
        hostPath: row.host_path,
        volumeName: row.volume_name,
        containerPath: row.container_path,
        readOnly: row.read_only
    }));
}

async function deployApplication(
    userId,
    serverId,
    applicationId,
    dependencies = {}
) {
    const agent =
        await getOwnedAgent(
            userId,
            serverId
        );
    const application =
        await getApplication(
            userId,
            serverId,
            applicationId
        );

    if (
        application.source_type === "ZIP" &&
        !isValidApplicationZipPath(
            application.source,
            application.id
        )
    ) {
        throw httpError(
            409,
            "Primero debes subir el archivo ZIP de la aplicación"
        );
    }

    if (
        ["DEPLOYING", "ROLLING_BACK"].includes(
            application.status
        )
    ) {
        throw httpError(
            409,
            "Ya hay un despliegue en curso para esta aplicación"
        );
    }

    const inFlight =
        await pool.query(
            `
            SELECT 1
            FROM agent_commands
            WHERE agent_id = $1
            AND command_type = 'APP_DEPLOY'
            AND status IN ('PENDING', 'IN_PROGRESS')
            AND (payload->>'applicationId')::int = $2
            LIMIT 1
            `,
            [agent.id, application.id]
        );

    if (inFlight.rows[0]) {
        throw httpError(
            409,
            "Ya hay un despliegue en curso para esta aplicación"
        );
    }

    if (
        application.domain &&
        !application.internal_port
    ) {
        throw httpError(
            400,
            "Define un puerto interno para poder usar un dominio"
        );
    }

    if (application.domain) {
        await assertDomainForServer(
            application.domain,
            agent,
            {
                excludeApplicationId:
                    application.id,
                verifyDomain:
                    dependencies.verifyDomain
            }
        );
    }

    const env =
        await getEnvPayload(application.id);
    const deploymentEnv =
        Object.fromEntries(
            Object.entries(env).filter(
                ([key]) =>
                    !key.startsWith(
                        "SERVERHUB_DATABASE_URL_"
                    )
            )
        );
    const volumes =
        await getVolumePayload(application.id);
    const databaseNetworks =
        await getDatabaseNetworks(application.id);

    const command =
        await commandService.createCommand(
            agent.id,
            "APP_DEPLOY",
            {
                applicationId:
                    application.id,
                name: application.name,
                sourceType:
                    application.source_type,
                source:
                    application.source,
                branch:
                    application.branch,
                internalPort:
                    application.internal_port,
                domain:
                    application.domain || null,
                restartPolicy:
                    application.restart_policy,
                cpuLimit:
                    application.cpu_limit,
                memoryLimit:
                    application.memory_limit,
                healthcheck:
                    application.healthcheck,
                containerName:
                    application.container_name,
                previousContainerName:
                    application
                        .previous_container_name,
                previousStatus:
                    application.status,
                env: deploymentEnv,
                volumes,
                databaseNetworks
            }
        );

    await pool.query(
        `
        INSERT INTO deployments
        (
            application_id,
            command_id,
            status,
            source_type,
            source,
            image,
            container_name,
            previous_container_name,
            started_at
        )
        VALUES ($1,$2,'PENDING',$3,$4,$5,$6,$7,CURRENT_TIMESTAMP)
        `,
        [
            application.id,
            command.id,
            application.source_type,
            application.source,
            application.image,
            application.container_name,
            application.previous_container_name
        ]
    );

    await pool.query(
        `
        UPDATE applications
        SET status = 'DEPLOYING',
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [application.id]
    );

    return {
        applicationId:
            application.id,
        commandId:
            command.id,
        status:
            "DEPLOYING"
    };
}

async function sendApplicationCommand(
    userId,
    serverId,
    applicationId,
    commandType
) {
    const agent =
        await getOwnedAgent(
            userId,
            serverId
        );
    const application =
        await getApplication(
            userId,
            serverId,
            applicationId
        );

    if (
        commandType ===
            "APP_GENERATE_DEPLOY_KEY" &&
        application.source_type !==
            "GIT_PRIVATE"
    ) {
        throw httpError(
            400,
            "Las deploy keys solo se usan con repositorios privados de GitHub"
        );
    }

    if (
        commandType ===
            "APP_PREPARE_ZIP_UPLOAD" &&
        application.source_type !==
            "ZIP"
    ) {
        throw httpError(
            400,
            "La subida ZIP solo está disponible para aplicaciones ZIP"
        );
    }

    let previousSource = null;
    if (
        commandType === "APP_ROLLBACK"
    ) {
        if (
            application.source_type === "COMPOSE"
        ) {
            const previous =
                await pool.query(
                    `
                    SELECT source
                    FROM deployments
                    WHERE application_id = $1
                    AND status = 'COMPLETED'
                    AND source_type = 'COMPOSE'
                    AND source <> $2
                    ORDER BY created_at DESC, id DESC
                    LIMIT 1
                    `,
                    [
                        application.id,
                        application.source
                    ]
                );
            previousSource =
                previous.rows[0]?.source || null;
        }
    }

    const command =
        await commandService.createCommand(
            agent.id,
            commandType,
            {
                applicationId:
                    application.id,
                sourceType:
                    application.source_type,
                source:
                    application.source,
                previousSource,
                containerName:
                    application.container_name,
                previousContainerName:
                    application
                        .previous_container_name,
                domain:
                    application.domain || null,
                internalPort:
                    application.internal_port
            }
        );

    let status =
        commandType === "APP_LOGS" ||
            commandType ===
                "APP_GENERATE_DEPLOY_KEY" ||
            commandType ===
                "APP_PREPARE_ZIP_UPLOAD" ||
            commandType ===
                "APP_ROUTE"
            ? application.status
            : "RUNNING";

    if (commandType === "APP_REMOVE") {
        status = "REMOVING";
    } else if (commandType === "APP_RESTART") {
        status = "RESTARTING";
    } else if (commandType === "APP_ROLLBACK") {
        status = "ROLLING_BACK";
    } else if (commandType === "APP_STOP") {
        status = "STOPPING";
    } else if (commandType === "APP_START") {
        status = "STARTING";
    }

    await pool.query(
        `
        UPDATE applications
        SET status = $2,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [
            application.id,
            status
        ]
    );

    return {
        applicationId:
            application.id,
        commandId:
            command.id,
        status
    };
}

async function replaceApplicationEnv(
    userId,
    serverId,
    applicationId,
    envInput
) {
    await getApplication(
        userId,
        serverId,
        applicationId
    );

    if (
        envInput === null ||
        typeof envInput !== "object" ||
        Array.isArray(envInput)
    ) {
        throw httpError(
            400,
            "Las variables de entorno deben enviarse como un objeto"
        );
    }

    const client =
        await pool.connect();

    try {
        await client.query("BEGIN");
        await client.query(
            `
            DELETE FROM env_vars
            WHERE application_id = $1
              AND left(key, 23) <> 'SERVERHUB_DATABASE_URL_'
            `,
            [applicationId]
        );

        for (
            const [key, value]
            of Object.entries(envInput)
        ) {
            if (
                !/^[A-Za-z_][A-Za-z0-9_]*$/.test(
                    key
                )
            ) {
                throw httpError(
                    400,
                    `Variable de entorno no válida: ${key}`
                );
            }
            if (
                key.startsWith(
                    "SERVERHUB_DATABASE_URL_"
                )
            ) {
                throw httpError(
                    400,
                    "El prefijo SERVERHUB_DATABASE_URL_ está reservado para las conexiones gestionadas"
                );
            }

            const secret =
                encryptValue(
                    String(value)
                );
            await client.query(
                `
                INSERT INTO env_vars
                (
                    application_id,
                    key,
                    encrypted_value,
                    iv,
                    auth_tag
                )
                VALUES ($1,$2,$3,$4,$5)
                `,
                [
                    applicationId,
                    key,
                    secret.encryptedValue,
                    secret.iv,
                    secret.authTag
                ]
            );
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

    await createAuditLog(
        "APPLICATION_ENV_UPDATED",
        {
            userId,
            serverId,
            applicationId
        }
    );

    return {
        applicationId,
        env:
            await getEnvPayload(
                applicationId
            )
    };
}

async function replaceApplicationVolumes(
    userId,
    serverId,
    applicationId,
    volumesInput
) {
    await getApplication(
        userId,
        serverId,
        applicationId
    );

    if (!Array.isArray(volumesInput)) {
        throw httpError(
            400,
            "Los volúmenes deben enviarse como una lista"
        );
    }

    const client =
        await pool.connect();

    try {
        await client.query("BEGIN");
        await client.query(
            `
            DELETE FROM app_volumes
            WHERE application_id = $1
            `,
            [applicationId]
        );

        for (
            const volume
            of volumesInput
        ) {
            if (
                typeof volume.containerPath !== "string" ||
                volume.containerPath.trim() === ""
            ) {
                throw httpError(
                    400,
                    "Toda ruta de volumen debe tener containerPath"
                );
            }

            await client.query(
                `
                INSERT INTO app_volumes
                (
                    application_id,
                    host_path,
                    volume_name,
                    container_path,
                    read_only
                )
                VALUES ($1,$2,$3,$4,$5)
                `,
                [
                    applicationId,
                    volume.hostPath || null,
                    volume.volumeName || null,
                    volume.containerPath.trim(),
                    Boolean(volume.readOnly)
                ]
            );
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

    await createAuditLog(
        "APPLICATION_VOLUMES_UPDATED",
        {
            userId,
            serverId,
            applicationId
        }
    );

    return {
        applicationId,
        volumes:
            await getVolumePayload(
                applicationId
            )
    };
}

async function setApplicationDomain(
    userId,
    serverId,
    applicationId,
    domainInput,
    dependencies = {}
) {
    const agent =
        await getOwnedAgent(
            userId,
            serverId
        );
    const application =
        await getApplication(
            userId,
            serverId,
            applicationId
        );

    const domain =
        parseApplicationDomain(
            domainInput
        );

    if (
        domain &&
        !application.internal_port
    ) {
        throw httpError(
            400,
            "Define un puerto interno para poder usar un dominio"
        );
    }

    if (domain) {
        await assertDomainForServer(
            domain,
            agent,
            {
                excludeApplicationId:
                    application.id,
                verifyDomain:
                    dependencies.verifyDomain
            }
        );
    }

    const client =
        await pool.connect();

    try {
        await client.query("BEGIN");

        if (domain) {
            await client.query(
                `
                INSERT INTO app_domains
                (
                    application_id,
                    domain,
                    status,
                    tls_status,
                    last_error,
                    updated_at
                )
                VALUES ($1,$2,'PENDING','PENDING',NULL,CURRENT_TIMESTAMP)
                ON CONFLICT (application_id)
                DO UPDATE SET
                    domain = EXCLUDED.domain,
                    status = 'PENDING',
                    tls_status = 'PENDING',
                    last_error = NULL,
                    updated_at = CURRENT_TIMESTAMP
                `,
                [
                    application.id,
                    domain
                ]
            );
        } else {
            await client.query(
                `
                DELETE FROM app_domains
                WHERE application_id = $1
                `,
                [application.id]
            );
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");

        if (isDomainUniqueViolation(error)) {
            throw httpError(
                409,
                `El dominio ${domain} ya está asociado a otra aplicación`
            );
        }

        throw error;
    } finally {
        client.release();
    }

    let commandId = null;

    if (
        application.status === "RUNNING" &&
        application.container_name
    ) {
        const command =
            await commandService.createCommand(
                agent.id,
                "APP_ROUTE",
                {
                    applicationId:
                        application.id,
                    containerName:
                        application.container_name,
                    previousContainerName:
                        application
                            .previous_container_name,
                    domain,
                    internalPort:
                        application.internal_port
                }
            );
        commandId = command.id;
    }

    await createAuditLog(
        "APPLICATION_DOMAIN_UPDATED",
        {
            serverId,
            applicationId:
                application.id,
            domain
        }
    );

    return {
        applicationId:
            application.id,
        domain,
        commandId
    };
}

async function getApplicationDeployments(
    userId,
    serverId,
    applicationId
) {
    await getApplication(
        userId,
        serverId,
        applicationId
    );

    const result =
        await pool.query(
            `
            SELECT *
            FROM deployments
            WHERE application_id = $1
            ORDER BY created_at DESC, id DESC
            LIMIT 50
            `,
            [applicationId]
        );

    return result.rows;
}

async function createApplicationZipUpload(
    userId,
    serverId,
    applicationId,
    prepareCommandId
) {
    const agent =
        await getOwnedAgent(
            userId,
            serverId
        );
    const application =
        await getApplication(
            userId,
            serverId,
            applicationId
        );

    if (
        application.source_type !== "ZIP"
    ) {
        throw httpError(
            400,
            "La subida ZIP solo está disponible para aplicaciones ZIP"
        );
    }

    const commandId =
        Number(prepareCommandId);

    if (
        !Number.isSafeInteger(commandId) ||
        commandId < 1 ||
        commandId > 2147483647
    ) {
        throw httpError(
            400,
            "Identificador de preparación ZIP no válido"
        );
    }

    const commandResult =
        await pool.query(
            `
            SELECT command_type, status, payload, result
            FROM agent_commands
            WHERE id = $1
            AND agent_id = $2
            `,
            [commandId, agent.id]
        );
    const prepareCommand =
        commandResult.rows[0];

    if (
        !prepareCommand ||
        prepareCommand.command_type !==
            "APP_PREPARE_ZIP_UPLOAD" ||
        prepareCommand.status !==
            "COMPLETED" ||
        Number(
            prepareCommand.payload
                ?.applicationId
        ) !== Number(application.id)
    ) {
        throw httpError(
            409,
            "La preparación de subida ZIP no ha finalizado correctamente"
        );
    }

    const uploadPath =
        prepareCommand.result
            ?.uploadPath;

    if (
        !isValidApplicationZipPath(
            uploadPath,
            application.id
        )
    ) {
        throw httpError(
            502,
            "El agente devolvió una ruta de subida ZIP no válida"
        );
    }

    const transfer =
        await createTransfer(
            userId,
            serverId,
            "UPLOAD",
            `app-${application.id}.zip`,
            uploadPath
        );

    return {
        transferId:
            transfer.transfer_id,
        status:
            transfer.status
    };
}

async function handleZipUploadCompletion(
    command
) {
    if (
        command.status !== "COMPLETED" ||
        !command.payload?.transferId
    ) {
        return;
    }

    const result =
        await pool.query(
            `
            SELECT server_id, file_path
            FROM file_transfers
            WHERE transfer_id = $1
            AND direction = 'UPLOAD'
            AND status = 'COMPLETED'
            `,
            [command.payload.transferId]
        );
    const transfer =
        result.rows[0];
    const match =
        typeof transfer?.file_path === "string"
            ? /(?:^|[\\/])\.serverhub[\\/]app-uploads[\\/]app-([1-9][0-9]*)[\\/]source\.zip$/.exec(
                transfer.file_path
            )
            : null;

    if (!match) {
        return;
    }

    const applicationId =
        Number(match[1]);

    if (
        !Number.isSafeInteger(applicationId) ||
        !isValidApplicationZipPath(
            transfer.file_path,
            applicationId
        )
    ) {
        return;
    }

    await pool.query(
        `
        UPDATE applications
        SET source = $2,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        AND server_id = $3
        AND source_type = 'ZIP'
        `,
        [
            applicationId,
            transfer.file_path,
            transfer.server_id
        ]
    );
}

async function handleCommandCompletion(command) {
    if (
        ![
            "APP_DEPLOY",
            "APP_START",
            "APP_STOP",
            "APP_RESTART",
            "APP_ROLLBACK",
            "APP_REMOVE"
        ].includes(command.command_type)
    ) {
        return;
    }

    const applicationId =
        command.payload?.applicationId;

    if (!applicationId) {
        return;
    }

    const successful =
        command.status === "COMPLETED";

    if (
        command.command_type ===
            "APP_DEPLOY"
    ) {
        await pool.query(
            `
            UPDATE deployments
            SET status = $2,
                error = $3,
                log = $4,
                image = COALESCE($5, image),
                completed_at = CURRENT_TIMESTAMP
            WHERE command_id = $1
            `,
            [
                command.id,
                successful
                    ? "COMPLETED"
                    : "FAILED",
                successful
                    ? null
                    : (
                        command.result
                            ?.error ||
                        command.result
                            ?.message ||
                        "El despliegue falló"
                    ),
                command.result
                    ?.log ||
                    null,
                successful
                    ? command.result?.image ||
                        null
                    : null
            ]
        );

        await pool.query(
            `
            UPDATE applications
            SET status = $2,
                image = COALESCE($4, image),
                previous_container_name = $3,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [
                applicationId,
                successful
                    ? "RUNNING"
                    : getFailedApplicationDeploymentStatus(
                        command.payload
                            ?.previousStatus
                    ),
                successful
                    ? (
                        command.result
                            ?.previousContainerName ||
                        null
                    )
                    : null,
                successful
                    ? command.result?.image ||
                        null
                    : null
            ]
        );

        if (successful) {
            await pool.query(
                `
                UPDATE app_domains
                SET status = 'ACTIVE',
                    tls_status =
                        COALESCE($2, tls_status),
                    last_error = $3,
                    updated_at =
                        CURRENT_TIMESTAMP
                WHERE application_id = $1
                `,
                [
                    applicationId,
                    command.result?.route
                        ?.tlsStatus || null,
                    command.result?.route
                        ?.error || null
                ]
            );
        }

        return;
    }

    if (
        command.command_type ===
            "APP_REMOVE" &&
        successful
    ) {
        await pool.query(
            `
            DELETE FROM applications
            WHERE id = $1
            `,
            [applicationId]
        );
        return;
    }

    if (
        command.command_type ===
            "APP_ROLLBACK"
    ) {
        const previousSource =
            command.payload?.previousSource;
        await pool.query(
            `
            UPDATE applications
            SET status = $2,
                source =
                    CASE
                        WHEN $3::boolean
                            THEN $4
                        ELSE source
                    END,
                previous_container_name = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            `,
            [
                applicationId,
                successful
                    ? "RUNNING"
                    : "FAILED",
                Boolean(
                    successful &&
                    previousSource
                ),
                previousSource
            ]
        );

        if (successful) {
            await pool.query(
                `
                UPDATE app_domains
                SET status = 'ACTIVE',
                    tls_status =
                        COALESCE($2, tls_status),
                    last_error = $3,
                    updated_at =
                        CURRENT_TIMESTAMP
                WHERE application_id = $1
                `,
                [
                    applicationId,
                    command.result?.route
                        ?.tlsStatus || null,
                    command.result?.route
                        ?.error || null
                ]
            );
        }

        return;
    }

    if (
        command.command_type ===
            "APP_ROUTE"
    ) {
        if (successful) {
            await pool.query(
                `
                UPDATE app_domains
                SET status = 'ACTIVE',
                    tls_status =
                        COALESCE($2, tls_status),
                    last_error = $3,
                    updated_at =
                        CURRENT_TIMESTAMP
                WHERE application_id = $1
                `,
                [
                    applicationId,
                    command.result?.route
                        ?.tlsStatus || null,
                    command.result?.route
                        ?.error || null
                ]
            );
        } else {
            await pool.query(
                `
                UPDATE app_domains
                SET status = 'FAILED',
                    last_error = $2,
                    updated_at =
                        CURRENT_TIMESTAMP
                WHERE application_id = $1
                `,
                [
                    applicationId,
                    command.result?.error ||
                        command.result?.message ||
                        "No se pudo actualizar el dominio"
                ]
            );
        }

        return;
    }
    const status =
        successful
            ? (
                command.command_type ===
                    "APP_STOP"
                    ? "STOPPED"
                    : "RUNNING"
            )
            : "FAILED";

    if (
        successful &&
        [
            "APP_START",
            "APP_STOP",
            "APP_RESTART"
        ].includes(
            command.command_type
        )
    ) {
        await pool.query(
            `
            UPDATE app_domains
            SET status = $2,
                updated_at = CURRENT_TIMESTAMP
            WHERE application_id = $1
            `,
            [
                applicationId,
                command.command_type ===
                    "APP_STOP"
                    ? "INACTIVE"
                    : "ACTIVE"
            ]
        );
    }

    await pool.query(
        `
        UPDATE applications
        SET status = $2,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [applicationId, status]
    );
}

module.exports = {
    listApplications,
    getApplication,
    createApplication,
    deployApplication,
    sendApplicationCommand,
    createApplicationZipUpload,
    setApplicationDomain,
    replaceApplicationEnv,
    replaceApplicationVolumes,
    handleZipUploadCompletion,
    getApplicationDeployments,
    handleCommandCompletion
};
