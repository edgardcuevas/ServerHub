const fs =
    require("fs");
const path =
    require("path");
const net =
    require("net");
const https =
    require("https");
const {
    domainToASCII
} = require("url");
const {
    ejecutarConProgreso
} = require(
    "../utils/exec.util"
);
const logger =
    require(
        "../utils/logger"
    );
const EDGE =
    require(
        "../config/edge"
    );

const LABEL_PATTERN =
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED_TLDS =
    new Set([
        "local",
        "internal",
        "localhost",
        "test",
        "invalid",
        "example"
    ]);

function normalizeDomain(value) {
    if (typeof value !== "string") {
        return null;
    }

    let input =
        value.trim().toLowerCase();

    if (input.endsWith(".")) {
        input = input.slice(0, -1);
    }

    if (
        input.length === 0 ||
        input.length > 253
    ) {
        return null;
    }

    const ascii =
        domainToASCII(input);

    if (
        !ascii ||
        ascii.length > 253 ||
        net.isIP(ascii)
    ) {
        return null;
    }

    const labels =
        ascii.split(".");

    if (labels.length < 2) {
        return null;
    }

    if (
        labels.some(
            label => !LABEL_PATTERN.test(label)
        )
    ) {
        return null;
    }

    const tld =
        labels[labels.length - 1];

    if (
        RESERVED_TLDS.has(tld) ||
        !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(
            tld
        )
    ) {
        return null;
    }

    return ascii;
}

function isValidPort(value) {
    const port =
        Number(value);

    return (
        Number.isInteger(port) &&
        port >= 1 &&
        port <= 65535
    );
}

function getPaths(directory) {
    return {
        directory,
        caddyfile:
            path.join(
                directory,
                "Caddyfile"
            ),
        stateFile:
            path.join(
                directory,
                "routes.json"
            ),
        backupFile:
            path.join(
                directory,
                "Caddyfile.bak"
            )
    };
}

function readText(filePath) {
    try {
        return fs.readFileSync(
            filePath,
            "utf8"
        );
    } catch (error) {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    }
}

function readState(filePath) {
    const content =
        readText(filePath);

    if (content === null) {
        return {
            version: 1,
            routes: {}
        };
    }

    try {
        const parsed =
            JSON.parse(content);

        if (
            parsed &&
            typeof parsed.routes === "object" &&
            parsed.routes !== null
        ) {
            return {
                version: 1,
                routes: parsed.routes
            };
        }
    } catch (error) {
        logger.warn(
            `No se pudo leer routes.json: ${error.message}`
        );
    }

    return {
        version: 1,
        routes: {}
    };
}

function writeStateAtomic(filePath, state) {
    const directory =
        path.dirname(filePath);

    fs.mkdirSync(
        directory,
        {
            recursive: true,
            mode: 0o700
        }
    );

    const temporary =
        `${filePath}.${process.pid}.tmp`;

    fs.writeFileSync(
        temporary,
        JSON.stringify(
            state,
            null,
            2
        ) + "\n",
        {
            mode: 0o600
        }
    );

    fs.renameSync(
        temporary,
        filePath
    );
}

function getCaddyOptions(deps = {}) {
    let config = {};

    try {
        config = require("../config/config.json");
    } catch (error) {
        config = {};
    }

    return {
        acmeCa:
            deps.acmeCa ??
            config.caddyAcmeCa ??
            config.caddy?.acmeCa ??
            process.env.SERVERHUB_CADDY_ACME_CA ??
            null,
        email:
            deps.caddyEmail ??
            config.caddyEmail ??
            config.caddy?.email ??
            process.env.SERVERHUB_CADDY_EMAIL ??
            null
    };
}

function buildCaddyfile(routes, options = {}) {
    const entries =
        Object.values(routes || {}).filter(
            route =>
                route &&
                typeof route.domain === "string" &&
                typeof route.targetIp === "string" &&
                isValidPort(route.internalPort)
        );

    if (entries.length === 0) {
        return EDGE.CONTENIDO_CADDYFILE;
    }

    const lines = [
        "# Generado por ServerHub. No editar a mano.",
        ""
    ];

    if (options.email || options.acmeCa) {
        lines.push("{");

        if (options.email) {
            lines.push(
                `    email ${options.email}`
            );
        }

        if (options.acmeCa) {
            lines.push(
                `    acme_ca ${options.acmeCa}`
            );
        }

        lines.push("}", "");
    }

    for (const route of entries) {
        lines.push(
            `https://${route.domain} {`
        );
        lines.push(
            `    reverse_proxy ${route.targetIp}:${route.internalPort}`
        );
        lines.push("}", "");
    }

    return lines.join("\n");
}

let lock =
    Promise.resolve();

function withLock(task) {
    const result =
        lock.then(
            task,
            task
        );

    lock =
        result.then(
            () => {},
            () => {}
        );

    return result;
}

function delay(milliseconds) {
    return new Promise(
        resolve =>
            setTimeout(
                resolve,
                milliseconds
            )
    );
}

async function getContainerIp(
    containerName,
    dependencies = {}
) {
    if (
        typeof dependencies.getContainerIp ===
        "function"
    ) {
        return dependencies.getContainerIp(
            containerName
        );
    }

    const runner =
        dependencies.runCommand ||
        ejecutarConProgreso;
    const result =
        await runner({
            comando: "docker",
            args: [
                "inspect",
                "-f",
                "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
                containerName
            ],
            timeoutMs: 30000
        });
    const ip =
        String(
            result?.stdout || ""
        ).trim();

    if (!net.isIP(ip)) {
        throw new Error(
            `No se pudo obtener la IP del contenedor ${containerName}`
        );
    }

    return ip;
}

async function reloadCaddy(dependencies = {}) {
    if (
        typeof dependencies.reloadCaddy ===
        "function"
    ) {
        return dependencies.reloadCaddy();
    }

    const runner =
        dependencies.runCommand ||
        ejecutarConProgreso;

    return runner({
        comando: "docker",
        args: [
            "exec",
            EDGE.CONTENEDOR_CADDY,
            "caddy",
            "reload",
            "--config",
            "/etc/caddy/Caddyfile",
            "--adapter",
            "caddyfile"
        ],
        timeoutMs: 30000
    });
}

async function probeTls(
    domain,
    dependencies = {}
) {
    if (
        typeof dependencies.probeTls ===
        "function"
    ) {
        return dependencies.probeTls(domain);
    }

    const attempts =
        dependencies.tlsAttempts || 30;
    const delayMs =
        dependencies.tlsDelayMs || 2000;
    let lastError = null;

    for (
        let attempt = 0;
        attempt < attempts;
        attempt += 1
    ) {
        const result =
            await new Promise(
                resolve => {
                    const socket =
                        https.request(
                            {
                                host: "127.0.0.1",
                                port: 443,
                                servername: domain,
                                path: "/",
                                method: "HEAD",
                                rejectUnauthorized: false,
                                timeout: 5000
                            },
                            response => {
                                response.resume();
                                resolve({
                                    ok: true,
                                    statusCode:
                                        response.statusCode
                                });
                            }
                        );

                    socket.on(
                        "error",
                        error => {
                            resolve({
                                ok: false,
                                error: error.message
                            });
                        }
                    );

                    socket.on(
                        "timeout",
                        () => {
                            socket.destroy();
                            resolve({
                                ok: false,
                                error: "timeout"
                            });
                        }
                    );

                    socket.end();
                }
            );

        if (result.ok) {
            return {
                ok: true,
                error: null
            };
        }

        lastError =
            result.error || null;

        if (attempt < attempts - 1) {
            await delay(delayMs);
        }
    }

    return {
        ok: false,
        error:
            lastError ||
            "No se pudo validar HTTPS"
    };
}

async function applyRoute(
    input,
    dependencies = {}
) {
    const directory =
        dependencies.caddyDirectory ||
        EDGE.RUTA_CADDY;
    const paths =
        getPaths(directory);

    return withLock(async () => {
        const state =
            readState(paths.stateFile);
        const id =
            String(
                input.applicationId
            );
        const previousContent =
            readText(paths.caddyfile);
        const hadRoute =
            Object.prototype.hasOwnProperty.call(
                state.routes,
                id
            );

        if (
            input.domain === null ||
            input.domain === ""
        ) {
            delete state.routes[id];
        } else {
            const domain =
                normalizeDomain(
                    input.domain
                );

            if (!domain) {
                throw new Error(
                    "Dominio no válido"
                );
            }

            const port =
                Number(
                    input.internalPort
                );

            if (!isValidPort(port)) {
                throw new Error(
                    "Puerto interno no válido"
                );
            }

            const ip =
                await getContainerIp(
                    input.containerName,
                    dependencies
                );

            state.routes[id] = {
                applicationId:
                    Number(id),
                domain,
                containerName:
                    input.containerName,
                internalPort: port,
                targetIp: ip,
                previousContainerName:
                    input.previousContainerName ||
                    null,
                updatedAt:
                    new Date().toISOString()
            };
        }

        const content =
            buildCaddyfile(
                state.routes,
                getCaddyOptions(
                    dependencies
                )
            );

        if (content !== previousContent) {
            fs.mkdirSync(
                directory,
                {
                    recursive: true,
                    mode: 0o700
                }
            );

            if (previousContent !== null) {
                fs.writeFileSync(
                    paths.backupFile,
                    previousContent,
                    {
                        mode: 0o644
                    }
                );
            }

            fs.writeFileSync(
                paths.caddyfile,
                content,
                {
                    mode: 0o644
                }
            );

            try {
                await reloadCaddy(
                    dependencies
                );
            } catch (error) {
                if (previousContent === null) {
                    try {
                        fs.rmSync(
                            paths.caddyfile,
                            {
                                force: true
                            }
                        );
                    } catch (cleanupError) {
                        // Ignorar.
                    }
                } else {
                    fs.writeFileSync(
                        paths.caddyfile,
                        previousContent,
                        {
                            mode: 0o644
                        }
                    );
                }

                try {
                    await reloadCaddy(
                        dependencies
                    );
                } catch (cleanupError) {
                    // Ignorar.
                }

                throw new Error(
                    `No se pudo recargar Caddy: ${error.message}`
                );
            }
        }

        writeStateAtomic(
            paths.stateFile,
            state
        );

        const route =
            state.routes[id] || null;
        let tlsResult = null;

        if (
            route &&
            dependencies.probeTls !== false
        ) {
            tlsResult =
                await probeTls(
                    route.domain,
                    dependencies
                );
        }

        return {
            domain:
                route
                    ? route.domain
                    : null,
            status:
                route
                    ? "ACTIVE"
                    : "INACTIVE",
            tlsStatus:
                route
                    ? (
                        tlsResult
                            ? (
                                tlsResult.ok
                                    ? "READY"
                                    : "FAILED"
                            )
                            : "PENDING"
                    )
                    : null,
            error:
                tlsResult && !tlsResult.ok
                    ? tlsResult.error
                    : null,
            target:
                route
                    ? `${route.targetIp}:${route.internalPort}`
                    : null
        };
    });
}

async function reconcileRoutes(
    dependencies = {}
) {
    const directory =
        dependencies.caddyDirectory ||
        EDGE.RUTA_CADDY;
    const paths =
        getPaths(directory);

    return withLock(async () => {
        const state =
            readState(paths.stateFile);
        const previousContent =
            readText(paths.caddyfile);
        let changed = false;

        for (const id of Object.keys(
            state.routes
        )) {
            const route =
                state.routes[id];

            try {
                const ip =
                    await getContainerIp(
                        route.containerName,
                        dependencies
                    );

                if (
                    ip &&
                    ip !== route.targetIp
                ) {
                    route.targetIp = ip;
                    route.updatedAt =
                        new Date().toISOString();
                    changed = true;
                }
            } catch (error) {
                // El contenedor puede no existir todavia.
            }
        }

        const content =
            buildCaddyfile(
                state.routes,
                getCaddyOptions(
                    dependencies
                )
            );

        if (content !== previousContent) {
            fs.mkdirSync(
                directory,
                {
                    recursive: true,
                    mode: 0o700
                }
            );

            if (previousContent !== null) {
                fs.writeFileSync(
                    paths.backupFile,
                    previousContent,
                    {
                        mode: 0o644
                    }
                );
            }

            fs.writeFileSync(
                paths.caddyfile,
                content,
                {
                    mode: 0o644
                }
            );

            try {
                await reloadCaddy(
                    dependencies
                );
                changed = true;
            } catch (error) {
                if (previousContent !== null) {
                    fs.writeFileSync(
                        paths.caddyfile,
                        previousContent,
                        {
                            mode: 0o644
                        }
                    );

                    try {
                        await reloadCaddy(
                            dependencies
                        );
                    } catch (cleanupError) {
                        // Ignorar.
                    }
                }

                throw new Error(
                    `No se pudo recargar Caddy: ${error.message}`
                );
            }
        }

        writeStateAtomic(
            paths.stateFile,
            state
        );

        return {
            routes:
                Object.keys(
                    state.routes
                ).length,
            changed
        };
    });
}

function startCaddyReconciliation(
    dependencies = {}
) {
    const run = () =>
        reconcileRoutes(
            dependencies
        ).catch(error => {
            logger.warn(
                `Reconciliacion de Caddy: ${error.message}`
            );
        });

    run();

    const timer =
        setInterval(
            run,
            5 * 60 * 1000
        );

    if (
        typeof timer.unref === "function"
    ) {
        timer.unref();
    }

    return timer;
}

module.exports = {
    normalizeDomain,
    isValidPort,
    getPaths,
    readState,
    writeStateAtomic,
    buildCaddyfile,
    getContainerIp,
    reloadCaddy,
    applyRoute,
    reconcileRoutes,
    probeTls,
    startCaddyReconciliation
};
