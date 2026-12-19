const fs = require("node:fs/promises");
const path = require("node:path");

const {
    ejecutarConProgreso
} = require(
    "../utils/exec.util"
);

const {
    crearComando,
    formatearComando
} = require(
    "../utils/command.util"
);

const {
    obtenerSistemaOperativo
} = require(
    "./system.service"
);

const packageManager =
    require(
        "../adapters/package-manager"
    );

const firewallAdapter =
    require(
        "../adapters/firewall"
    );

const selinux =
    require(
        "../adapters/selinux"
    );

/**
 * La receta es fija. El backend no puede pedir comandos libres:
 * solo estas claves, en este orden.
 */
const PASOS = Object.freeze([
    "inspect",
    "packages",
    "docker",
    "docker-service",
    "edge-network",
    "caddy",
    "firewall",
    "deploy-user"
]);

const {
    RED_EDGE,
    CONTENEDOR_CADDY,
    RUTA_CADDY,
    IMAGEN_CADDY,
    CONTENIDO_CADDYFILE
} = require(
    "../config/edge"
);

const RUTA_BASE = "/opt/serverhub";
const USUARIO_DESPLIEGUE = "deploy";

// Docker CE arranca con SELinux desactivado por defecto (al menos en
// Fedora 45): sin esta clave el host queda Enforcing pero los
// contenedores corren unconfined y los volumenes no se etiquetan.
const RUTA_DAEMON_DOCKER = "/etc/docker/daemon.json";

const RAM_MINIMA_BYTES =
    1024 * 1024 * 1024;

const DISCO_MINIMO_BYTES =
    3 * 1024 * 1024 * 1024;

const DISCO_RECOMENDADO_BYTES =
    5 * 1024 * 1024 * 1024;

const PUERTOS_WEB = [80, 443];

const NOMBRES_PROCESO_PERMITIDOS =
    /caddy|docker-proxy|serverhub/i;

function errorPreparacion(
    code,
    message,
    detalles = {}
) {

    const error = new Error(message);

    error.code = code;
    error.detalles = detalles;

    return error;

}

function dependenciasPorDefecto() {

    return {
        obtenerSistema:
            obtenerSistemaOperativo,
        leerArchivo:
            ruta =>
                fs.readFile(ruta, "utf8"),
        existeRuta:
            async ruta => {

                try {

                    await fs.access(ruta);
                    return true;

                } catch {

                    return false;

                }

            },
        crearDirectorio:
            ruta =>
                fs.mkdir(
                    ruta,
                    {
                        recursive: true,
                        mode: 0o755
                    }
                ),
        escribirArchivo:
            async (
                ruta,
                contenido,
                modo = 0o644
            ) => {

                await fs.mkdir(
                    path.dirname(ruta),
                    {
                        recursive: true,
                        mode: 0o755
                    }
                );

                await fs.writeFile(
                    ruta,
                    contenido,
                    { mode: modo }
                );

                await fs.chmod(ruta, modo);

            }
    };

}

function prepararContexto(contexto = {}) {

    return {
        sistema: contexto.sistema || null,
        reportEvent:
            typeof contexto.reportEvent ===
            "function"
                ? contexto.reportEvent
                : () => {},
        ejecutar:
            typeof contexto.ejecutar ===
            "function"
                ? contexto.ejecutar
                : ejecutarConProgreso,
        dependencias: {
            ...dependenciasPorDefecto(),
            ...(contexto.dependencias || {})
        },
        preflight:
            contexto.preflight || null
    };

}

function esSistemaPreparable(sistema = {}) {

    const platform =
        String(
            sistema.platform || ""
        ).toLowerCase();

    const family =
        String(
            sistema.family || ""
        ).toLowerCase();

    if (
        platform !== "linux" &&
        !packageManager.gestorDeFamilia(
            family
        )
    ) {

        return {
            ok: false,
            motivo:
                "La preparación automática solo está disponible en Linux"
        };

    }

    const gestor =
        packageManager.gestorDeFamilia(
            family
        );

    if (!gestor) {

        return {
            ok: false,
            motivo:
                `Distribución no soportada: ${sistema.distro || family || "desconocida"}`
        };

    }

    return {
        ok: true,
        gestor,
        motivo: null
    };

}

function parsearMemoriaTotalBytes(
    contenidoMeminfo
) {

    const match =
        String(contenidoMeminfo || "")
            .match(
                /^MemTotal:\s+(\d+)\s+kB/im
            );

    if (!match) {
        return null;
    }

    const kb = Number(match[1]);

    return Number.isFinite(kb)
        ? kb * 1024
        : null;

}

function parsearDiscoLibreBytes(salidaDf) {

    const lineas =
        String(salidaDf || "")
            .split(/\r?\n/)
            .filter(Boolean);

    if (lineas.length < 2) {
        return null;
    }

    const campos =
        lineas[1].trim().split(/\s+/);

    if (campos.length < 4) {
        return null;
    }

    const kb = Number(campos[3]);

    return Number.isFinite(kb)
        ? kb * 1024
        : null;

}

/**
 * `ss -ltnpH` imprime una linea por socket. La direccion local es
 * el cuarto campo y el proceso viaja en users:(("nombre",...)).
 */
function parsearPuertosEscuchando(salidaSs) {

    const vistos =
        new Map();

    for (
        const linea of
        String(salidaSs || "")
            .split(/\r?\n/)
    ) {

        const limpia = linea.trim();

        if (!limpia) {
            continue;
        }

        const campos =
            limpia.split(/\s+/);

        if (campos.length < 5) {
            continue;
        }

        const direccion = campos[3];
        const corte =
            direccion.lastIndexOf(":");

        if (corte === -1) {
            continue;
        }

        const puerto =
            Number(
                direccion.slice(corte + 1)
            );

        if (
            !Number.isInteger(puerto) ||
            puerto < 1 ||
            puerto > 65535
        ) {
            continue;
        }

        const proceso =
            limpia.match(
                /users:\(\("([^"]+)"/
            );

        if (vistos.has(puerto)) {
            continue;
        }

        vistos.set(
            puerto,
            {
                puerto,
                proceso: proceso
                    ? proceso[1]
                    : null
            }
        );

    }

    return [...vistos.values()]
        .sort(
            (a, b) =>
                a.puerto - b.puerto
        );

}

function procesoEnPuerto(
    puertos,
    numero
) {

    return (
        (puertos || [])
            .find(
                entrada =>
                    entrada.puerto === numero
            ) || null
    );

}

function esProcesoSeguro(proceso) {

    return (
        typeof proceso === "string" &&
        NOMBRES_PROCESO_PERMITIDOS.test(
            proceso
        )
    );

}

function evaluarPreflight(hechos = {}) {

    const bloqueos = [];
    const avisos = [];

    const sistema =
        hechos.sistema || {};

    if (!hechos.esLinux) {

        bloqueos.push({
            code: "sistema_no_linux",
            message:
                "La preparación automática solo está disponible en Linux"
        });

    } else {

        const soporte =
            esSistemaPreparable(sistema);

        if (!soporte.ok) {

            bloqueos.push({
                code: "distro_no_soportada",
                message: soporte.motivo
            });

        }

        if (!hechos.root) {

            bloqueos.push({
                code: "sin_privilegios",
                message:
                    "El agente debe ejecutarse como root para preparar el servidor"
            });

        }

        if (
            hechos.memoriaTotalBytes !==
                null &&
            hechos.memoriaTotalBytes !==
                undefined &&
            hechos.memoriaTotalBytes <
                RAM_MINIMA_BYTES
        ) {

            bloqueos.push({
                code: "ram_insuficiente",
                message:
                    "Se requieren al menos 1 GB de RAM"
            });

        }

        if (
            hechos.discoLibreBytes !==
                null &&
            hechos.discoLibreBytes !==
                undefined &&
            hechos.discoLibreBytes <
                DISCO_MINIMO_BYTES
        ) {

            bloqueos.push({
                code: "disco_insuficiente",
                message:
                    "Se requieren al menos 3 GB libres en /"
            });

        } else if (
            hechos.discoLibreBytes !==
                null &&
            hechos.discoLibreBytes !==
                undefined &&
            hechos.discoLibreBytes <
                DISCO_RECOMENDADO_BYTES
        ) {

            avisos.push({
                code: "disco_bajo",
                message:
                    "Quedan menos de 5 GB libres en /: Docker y los despliegues pueden consumir espacio"
            });

        }

        for (const puerto of PUERTOS_WEB) {

            const ocupado =
                procesoEnPuerto(
                    hechos.puertos,
                    puerto
                );

            if (!ocupado) {
                continue;
            }

            if (
                esProcesoSeguro(
                    ocupado.proceso
                )
            ) {
                continue;
            }

            bloqueos.push({
                code: `puerto_${puerto}_ocupado`,
                message:
                    `El puerto ${puerto} ya lo usa ` +
                    `${ocupado.proceso || "otro proceso"}`
            });

        }

    }

    if (hechos.reinicioPendiente) {

        avisos.push({
            code: "reinicio_pendiente",
            message:
                "Hay un reinicio pendiente de actualizaciones anteriores"
        });

    }

    if (
        hechos.selinux === "enforcing"
    ) {

        avisos.push({
            code: "selinux_enforcing",
            message:
                "SELinux está en enforcing: los volúmenes de Caddy se etiquetarán con :Z"
        });

    }

    if (
        hechos.docker?.instalado &&
        !hechos.docker?.servicioActivo
    ) {

        avisos.push({
            code: "docker_inactivo",
            message:
                "Docker está instalado pero el servicio no responde"
        });

    }

    return {
        ok: bloqueos.length === 0,
        bloqueos,
        avisos
    };

}

function interpretarEstadoContenedor(
    resultado
) {

    if (!resultado || !resultado.ok) {
        return "missing";
    }

    const texto =
        String(resultado.stdout || "")
            .trim()
            .toLowerCase();

    if (
        texto === "true" ||
        texto === "running"
    ) {
        return "running";
    }

    return "stopped";

}

function accionContenedor(estado) {

    if (estado === "running") {
        return "omitir";
    }

    if (estado === "stopped") {
        return "iniciar";
    }

    return "crear";

}

function argumentosContenedorCaddy({
    estadoSelinux = "disabled"
} = {}) {

    const etiqueta =
        selinux.necesitaEtiquetaSelinux(
            estadoSelinux
        )
            ? ":Z"
            : "";

    return [
        "run",
        "-d",
        "--name",
        CONTENEDOR_CADDY,
        "--restart",
        "unless-stopped",
        "--network",
        RED_EDGE,
        "-p",
        "80:80",
        "-p",
        "443:443",
        "-v",
        `${RUTA_CADDY}/Caddyfile:/etc/caddy/Caddyfile${etiqueta}`,
        "-v",
        `${RUTA_CADDY}/data:/data${etiqueta}`,
        "-v",
        `${RUTA_CADDY}/config:/config${etiqueta}`,
        IMAGEN_CADDY
    ];

}

function validarPaso(paso) {

    if (!PASOS.includes(paso)) {

        throw errorPreparacion(
            "paso_no_valido",
            `Paso de preparación no válido: ${paso}`
        );

    }

}

function crearEjecutor(contexto) {

    return async paso => {

        if (!paso.silencioso) {

            contexto.reportEvent(
                "system",
                `$ ${formatearComando(paso)}`
            );

        }

        return contexto.ejecutar({
            comando: paso.comando,
            args: paso.args,
            env: paso.env,
            timeoutMs:
                paso.timeoutMs ||
                20 * 60 * 1000,
            onLine: (stream, linea) => {

                if (!paso.silencioso) {

                    contexto.reportEvent(
                        stream,
                        linea
                    );

                }

            }
        });

    };

}

async function intentar(exec, paso) {

    try {

        const resultado = await exec(paso);

        return {
            ok: true,
            code: 0,
            stdout: resultado?.stdout || "",
            stderr: ""
        };

    } catch (error) {

        return {
            ok: false,
            code:
                error.exitCode ??
                null,
            stdout:
                error.stdout || "",
            stderr:
                error.stderr || "",
            error
        };

    }

}

async function detectarFirewall(
    exec,
    family
) {

    const ufwVersion =
        await intentar(
            exec,
            crearComando({
                comando: "ufw",
                args: ["--version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const firewalldVersion =
        await intentar(
            exec,
            crearComando({
                comando: "firewall-cmd",
                args: ["--version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const gestor =
        firewallAdapter.elegirGestorFirewall({
            family,
            tieneUfw: ufwVersion.ok,
            tieneFirewalld:
                firewalldVersion.ok
        });

    let estado = {
        instalado: false,
        activo: false,
        reglas: [],
        servicios: [],
        puertos: []
    };

    if (
        gestor === "ufw" &&
        ufwVersion.ok
    ) {

        const status =
            await intentar(
                exec,
                crearComando({
                    comando: "ufw",
                    args: ["status"],
                    silencioso: true,
                    timeoutMs: 15000
                })
            );

        estado = {
            instalado: true,
            ...firewallAdapter.parsearEstadoUfw(
                status.stdout
            )
        };

    }

    if (
        gestor === "firewalld" &&
        firewalldVersion.ok
    ) {

        const status =
            await intentar(
                exec,
                crearComando({
                    comando: "firewall-cmd",
                    args: ["--list-all"],
                    silencioso: true,
                    timeoutMs: 15000
                })
            );

        estado = {
            instalado: true,
            ...firewallAdapter.parsearEstadoFirewalld(
                status.stdout
            )
        };

    }

    return {
        gestor,
        instalado: estado.instalado,
        activo: estado.activo,
        reglas: estado.reglas || [],
        servicios: estado.servicios || [],
        puertos: estado.puertos || []
    };

}

async function inspeccionarServidor(
    contexto = {}
) {

    const ctx =
        prepararContexto(contexto);

    const sistema =
        ctx.sistema ||
        await ctx.dependencias
            .obtenerSistema();

    const platform =
        String(
            sistema.platform || ""
        ).toLowerCase();

    const esLinux =
        platform === "linux";

    if (!esLinux) {

        const hechos = {
            sistema,
            esLinux: false,
            root: false,
            memoriaTotalBytes: null,
            discoLibreBytes: null,
            puertos: [],
            puertoSsh: 22,
            docker: {
                instalado: false,
                servicioActivo: false,
                version: "",
                compose: ""
            },
            caddy: {
                activo: false
            },
            firewall: {
                gestor: null,
                instalado: false,
                activo: false,
                reglas: [],
                servicios: [],
                puertos: []
            },
            selinux: "disabled",
            reinicioPendiente: false
        };

        return {
            ...hechos,
            preflight:
                evaluarPreflight(hechos)
        };

    }

    const exec = crearEjecutor(ctx);

    const idU =
        await intentar(
            exec,
            crearComando({
                comando: "id",
                args: ["-u"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    let memoriaTotalBytes = null;

    try {

        memoriaTotalBytes =
            parsearMemoriaTotalBytes(
                await ctx.dependencias
                    .leerArchivo(
                        "/proc/meminfo"
                    )
            );

    } catch {

        memoriaTotalBytes = null;

    }

    const df =
        await intentar(
            exec,
            crearComando({
                comando: "df",
                args: ["-Pk", "/"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const ss =
        await intentar(
            exec,
            crearComando({
                comando: "ss",
                args: ["-ltnpH"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const puertos =
        parsearPuertosEscuchando(
            ss.stdout
        );

    const sshdT =
        await intentar(
            exec,
            crearComando({
                comando: "sshd",
                args: ["-T"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    let configSsh = "";

    try {

        configSsh =
            await ctx.dependencias
                .leerArchivo(
                    "/etc/ssh/sshd_config"
                );

    } catch {

        configSsh = "";

    }

    const puertoSsh =
        firewallAdapter.parsearPuertoSsh({
            salidaSshdT: sshdT.stdout,
            contenidoConfig: configSsh
        });

    const getenforce =
        await intentar(
            exec,
            crearComando({
                comando: "getenforce",
                args: [],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const estadoSelinux =
        selinux.interpretarSelinux(
            getenforce.stdout
        );

    const versionDocker =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: ["--version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const versionCompose =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: ["compose", "version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const dockerInstalado =
        packageManager.dockerOperativo({
            version: versionDocker.stdout,
            compose: versionCompose.stdout
        });

    let dockerServicioActivo = false;

    if (dockerInstalado) {

        dockerServicioActivo =
            (await intentar(
                exec,
                crearComando({
                    comando: "docker",
                    args: ["info"],
                    silencioso: true,
                    timeoutMs: 15000
                })
            )).ok;

    }

    let caddyActivo = false;

    if (dockerInstalado) {

        const inspeccion =
            await intentar(
                exec,
                crearComando({
                    comando: "docker",
                    args: [
                        "inspect",
                        "--format",
                        "{{.State.Running}}",
                        CONTENEDOR_CADDY
                    ],
                    silencioso: true,
                    timeoutMs: 15000
                })
            );

        caddyActivo =
            interpretarEstadoContenedor(
                inspeccion
            ) === "running";

    }

    const estadoFirewall =
        await detectarFirewall(
            exec,
            sistema.family
        );

    let reinicioPendiente = false;

    if (
        packageManager.gestorDeFamilia(
            sistema.family
        ) === "apt"
    ) {

        reinicioPendiente =
            await ctx.dependencias
                .existeRuta(
                    "/var/run/reboot-required"
                );

    } else {

        const needsRestarting =
            await intentar(
                exec,
                crearComando({
                    comando:
                        "needs-restarting",
                    args: ["-r"],
                    silencioso: true,
                    timeoutMs: 30000
                })
            );

        reinicioPendiente =
            packageManager.interpretarNecesitaReinicio(
                sistema.family,
                {
                    code:
                        needsRestarting.code,
                    salida:
                        needsRestarting.stdout +
                        needsRestarting.stderr
                }
            );

    }

    const hechos = {
        sistema,
        esLinux,
        root:
            idU.ok &&
            idU.stdout.trim() === "0",
        memoriaTotalBytes,
        discoLibreBytes:
            parsearDiscoLibreBytes(
                df.stdout
            ),
        puertos,
        puertoSsh,
        docker: {
            instalado: dockerInstalado,
            servicioActivo:
                dockerServicioActivo,
            version:
                versionDocker.stdout.trim(),
            compose:
                versionCompose.stdout.trim()
        },
        caddy: {
            activo: caddyActivo
        },
        firewall: estadoFirewall,
        selinux: estadoSelinux,
        reinicioPendiente
    };

    return {
        ...hechos,
        preflight:
            evaluarPreflight(hechos)
    };

}

async function ejecutarPasoPaquetes(
    exec,
    ctx,
    sistema
) {

    const pasos =
        packageManager.crearPlanActualizacion(
            sistema.family
        );

    for (const paso of pasos) {
        await exec(paso);
    }

    let reinicioPendiente = false;

    if (
        packageManager.gestorDeFamilia(
            sistema.family
        ) === "apt"
    ) {

        reinicioPendiente =
            await ctx.dependencias
                .existeRuta(
                    "/var/run/reboot-required"
                );

    } else {

        const resultado =
            await intentar(
                exec,
                crearComando({
                    comando:
                        "needs-restarting",
                    args: ["-r"],
                    silencioso: true,
                    timeoutMs: 30000
                })
            );

        reinicioPendiente =
            packageManager.interpretarNecesitaReinicio(
                sistema.family,
                {
                    code: resultado.code,
                    salida:
                        resultado.stdout +
                        resultado.stderr
                }
            );

    }

    return {
        summary: {
            pasos: pasos.length,
            reinicioPendiente
        },
        requiresReboot:
            reinicioPendiente
    };

}

async function ejecutarPasoDocker(
    exec,
    ctx,
    sistema
) {

    const version =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: ["--version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const compose =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: ["compose", "version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    if (
        packageManager.dockerOperativo({
            version: version.stdout,
            compose: compose.stdout
        })
    ) {

        return {
            summary: {
                omitido: true,
                instalado: true
            }
        };

    }

    const plan =
        packageManager.crearPlanDocker({
            family: sistema.family,
            codename: sistema.codename,
            release: sistema.release,
            architecture:
                sistema.architecture
        });

    if (!plan.soportado) {

        throw errorPreparacion(
            "docker_no_soportado",
            plan.motivo
        );

    }

    if (plan.archivoRepo) {

        await ctx.dependencias
            .escribirArchivo(
                plan.archivoRepo.ruta,
                plan.archivoRepo.contenido,
                0o644
            );

    }

    for (const paso of plan.pasos) {
        await exec(paso);
    }

    const comprobacion =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: ["compose", "version"],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    if (!comprobacion.ok) {

        throw errorPreparacion(
            "docker_sin_compose",
            "Docker se instaló pero el plugin de Compose no responde"
        );

    }

    return {
        summary: {
            omitido: false,
            instalado: true
        }
    };

}

function esperar(ms) {

    return new Promise(
        resolve => setTimeout(resolve, ms)
    );

}

function fusionarSelinuxDocker(contenido) {

    const texto =
        String(contenido || "").trim();

    let config = {};

    if (texto) {

        try {

            config = JSON.parse(texto);

        } catch {

            throw errorPreparacion(
                "docker_config_invalido",
                "El archivo /etc/docker/daemon.json no es JSON válido; no se modifica"
            );

        }

        if (
            !config ||
            typeof config !== "object" ||
            Array.isArray(config)
        ) {

            throw errorPreparacion(
                "docker_config_invalido",
                "El archivo /etc/docker/daemon.json debe contener un objeto JSON"
            );

        }

    }

    if (config["selinux-enabled"] === true) {

        return {
            cambiada: false,
            contenido: texto ? `${texto}\n` : null
        };

    }

    return {
        cambiada: true,
        contenido:
            JSON.stringify(
                {
                    ...config,
                    "selinux-enabled": true
                },
                null,
                2
            ) + "\n"
    };

}

async function ejecutarPasoDockerService(
    exec,
    ctx,
    hechos = {}
) {

    const aplicarSelinux =
        hechos.selinux === "enforcing";

    let reiniciarDocker = false;

    if (aplicarSelinux) {

        const deps =
            ctx &&
            ctx.dependencias
                ? ctx.dependencias
                : dependenciasPorDefecto();

        const existe =
            await deps.existeRuta(
                RUTA_DAEMON_DOCKER
            );

        const contenido =
            existe
                ? await deps.leerArchivo(
                    RUTA_DAEMON_DOCKER
                )
                : "";

        const fusion =
            fusionarSelinuxDocker(contenido);

        if (fusion.cambiada) {

            await deps.escribirArchivo(
                RUTA_DAEMON_DOCKER,
                fusion.contenido,
                0o644
            );

            reiniciarDocker = true;

        }

    }

    await exec(
        crearComando({
            id: "systemctl-enable-docker",
            descripcion:
                "Habilitar Docker al arrancar",
            comando: "systemctl",
            args: ["enable", "docker"]
        })
    );

    await exec(
        crearComando({
            id: reiniciarDocker
                ? "systemctl-restart-docker"
                : "systemctl-start-docker",
            descripcion: reiniciarDocker
                ? "Reiniciar Docker para aplicar SELinux"
                : "Arrancar Docker",
            comando: "systemctl",
            args: [
                reiniciarDocker
                    ? "restart"
                    : "start",
                "docker"
            ]
        })
    );

    let activo = false;

    for (let intento = 0; intento < 10; intento += 1) {

        const info =
            await intentar(
                exec,
                crearComando({
                    comando: "docker",
                    args: ["info"],
                    silencioso: true,
                    timeoutMs: 15000
                })
            );

        if (info.ok) {

            activo = true;
            break;

        }

        await esperar(1000);

    }

    if (!activo) {

        throw errorPreparacion(
            "docker_no_responde",
            "Docker no respondió después de arrancar el servicio"
        );

    }

    if (aplicarSelinux) {

        const seguridad =
            await intentar(
                exec,
                crearComando({
                    comando: "docker",
                    args: [
                        "info",
                        "--format",
                        "{{json .SecurityOptions}}"
                    ],
                    silencioso: true,
                    timeoutMs: 15000
                })
            );

        if (
            !seguridad.ok ||
            !/selinux/i.test(seguridad.stdout)
        ) {

            throw errorPreparacion(
                "docker_sin_selinux",
                "Docker no quedó con soporte SELinux activo pese a estar en Enforcing"
            );

        }

    }

    return {
        summary: {
            activo: true,
            ...(aplicarSelinux
                ? { selinux: true }
                : {})
        }
    };

}

async function ejecutarPasoRedEdge(exec) {

    const inspeccion =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: [
                    "network",
                    "inspect",
                    RED_EDGE
                ],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    if (inspeccion.ok) {

        return {
            summary: {
                red: RED_EDGE,
                omitido: true
            }
        };

    }

    await exec(
        crearComando({
            descripcion:
                `Crear red ${RED_EDGE}`,
            comando: "docker",
            args: [
                "network",
                "create",
                RED_EDGE
            ]
        })
    );

    return {
        summary: {
            red: RED_EDGE,
            omitido: false
        }
    };

}

async function ejecutarPasoCaddy(
    exec,
    ctx,
    hechos
) {

    await ctx.dependencias
        .crearDirectorio(
            `${RUTA_CADDY}/data`
        );

    await ctx.dependencias
        .crearDirectorio(
            `${RUTA_CADDY}/config`
        );

    const rutaCaddyfile =
        `${RUTA_CADDY}/Caddyfile`;

    if (
        !(await ctx.dependencias
            .existeRuta(rutaCaddyfile))
    ) {

        await ctx.dependencias
            .escribirArchivo(
                rutaCaddyfile,
                CONTENIDO_CADDYFILE,
                0o644
            );

    }

    const inspeccion =
        await intentar(
            exec,
            crearComando({
                comando: "docker",
                args: [
                    "inspect",
                    "--format",
                    "{{.State.Running}}",
                    CONTENEDOR_CADDY
                ],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    const estado =
        interpretarEstadoContenedor(
            inspeccion
        );

    const accion =
        accionContenedor(estado);

    if (accion === "iniciar") {

        await exec(
            crearComando({
                descripcion:
                    "Arrancar Caddy existente",
                comando: "docker",
                args: [
                    "start",
                    CONTENEDOR_CADDY
                ]
            })
        );

    }

    if (accion === "crear") {

        await exec(
            crearComando({
                descripcion:
                    "Crear contenedor Caddy",
                comando: "docker",
                args:
                    argumentosContenedorCaddy({
                        estadoSelinux:
                            hechos.selinux
                    }),
                timeoutMs:
                    10 * 60 * 1000
            })
        );

    }

    return {
        summary: {
            contenedor:
                CONTENEDOR_CADDY,
            red: RED_EDGE,
            accion
        }
    };

}

async function ejecutarPasoFirewall(
    exec,
    hechos,
    sistema
) {

    const plan =
        firewallAdapter.crearPlanFirewall({
            gestor:
                hechos.firewall.gestor ||
                firewallAdapter.elegirGestorFirewall({
                    family: sistema.family
                }),
            puertoSsh: hechos.puertoSsh,
            puertosWeb: PUERTOS_WEB,
            estado: {
                instalado:
                    hechos.firewall
                        .instalado,
                activo:
                    hechos.firewall.activo,
                reglas:
                    hechos.firewall.reglas,
                servicios:
                    hechos.firewall.servicios,
                puertos:
                    hechos.firewall.puertos
            }
        });

    if (!plan.soportado) {

        throw errorPreparacion(
            "firewall_no_soportado",
            plan.motivo
        );

    }

    for (const paso of plan.pasos) {
        await exec(paso);
    }

    const estadoFinal =
        await detectarFirewall(
            exec,
            sistema.family
        );

    if (!estadoFinal.activo) {

        throw errorPreparacion(
            "firewall_inactivo",
            "El firewall no quedó activo después de aplicar las reglas"
        );

    }

    return {
        summary: {
            gestor: estadoFinal.gestor,
            puertoSsh: hechos.puertoSsh,
            puertosWeb: PUERTOS_WEB,
            activo: true
        }
    };

}

async function ejecutarPasoUsuarioDespliegue(
    exec
) {

    const existe =
        await intentar(
            exec,
            crearComando({
                comando: "id",
                args: [
                    "-u",
                    USUARIO_DESPLIEGUE
                ],
                silencioso: true,
                timeoutMs: 15000
            })
        );

    if (!existe.ok) {

        await exec(
            crearComando({
                descripcion:
                    `Crear usuario ${USUARIO_DESPLIEGUE}`,
                comando: "useradd",
                args: [
                    "--create-home",
                    "--shell",
                    "/bin/bash",
                    USUARIO_DESPLIEGUE
                ]
            })
        );

    }

    await exec(
        crearComando({
            descripcion:
                "Añadir usuario al grupo docker",
            comando: "usermod",
            args: [
                "-aG",
                "docker",
                USUARIO_DESPLIEGUE
            ]
        })
    );

    return {
        summary: {
            usuario: USUARIO_DESPLIEGUE,
            creado: !existe.ok,
            grupoDocker: true
        }
    };

}

async function ejecutarPasoPreparacion(
    paso,
    contexto = {}
) {

    validarPaso(paso);

    const ctx =
        prepararContexto(contexto);

    const sistema =
        ctx.sistema ||
        await ctx.dependencias
            .obtenerSistema();

    const soporte =
        esSistemaPreparable(sistema);

    if (!soporte.ok) {

        return {
            status: "BLOCKED",
            step: paso,
            summary: {
                motivo: soporte.motivo
            },
            warnings: [],
            requiresReboot: false
        };

    }

    const hechos =
        ctx.preflight ||
        await inspeccionarServidor({
            ...ctx,
            sistema
        });

    const preflight =
        hechos.preflight ||
        evaluarPreflight(hechos);

    if (paso === "inspect") {

        return {
            status: "COMPLETED",
            step: paso,
            summary: {
                sistema:
                    hechos.sistema,
                preflight,
                hechos
            },
            warnings:
                preflight.avisos,
            requiresReboot:
                hechos.reinicioPendiente
        };

    }

    if (!preflight.ok) {

        return {
            status: "BLOCKED",
            step: paso,
            summary: {
                preflight
            },
            warnings:
                preflight.avisos,
            requiresReboot:
                hechos.reinicioPendiente
        };

    }

    const exec = crearEjecutor(ctx);

    let resultado;

    switch (paso) {

        case "packages":

            resultado =
                await ejecutarPasoPaquetes(
                    exec,
                    ctx,
                    hechos.sistema
                );

            break;

        case "docker":

            resultado =
                await ejecutarPasoDocker(
                    exec,
                    ctx,
                    hechos.sistema
                );

            break;

        case "docker-service":

            resultado =
                await ejecutarPasoDockerService(
                    exec,
                    ctx,
                    hechos
                );

            break;

        case "edge-network":

            resultado =
                await ejecutarPasoRedEdge(
                    exec
                );

            break;

        case "caddy":

            resultado =
                await ejecutarPasoCaddy(
                    exec,
                    ctx,
                    hechos
                );

            break;

        case "firewall":

            resultado =
                await ejecutarPasoFirewall(
                    exec,
                    hechos,
                    hechos.sistema
                );

            break;

        case "deploy-user":

            resultado =
                await ejecutarPasoUsuarioDespliegue(
                    exec
                );

            break;

        default:

            throw errorPreparacion(
                "paso_no_valido",
                `Paso de preparación no válido: ${paso}`
            );

    }

    return {
        status: "COMPLETED",
        step: paso,
        summary: resultado.summary,
        warnings: preflight.avisos,
        requiresReboot:
            resultado.requiresReboot ||
            hechos.reinicioPendiente
    };

}

module.exports = {
    PASOS,
    RED_EDGE,
    CONTENEDOR_CADDY,
    RUTA_BASE,
    RUTA_CADDY,
    IMAGEN_CADDY,
    USUARIO_DESPLIEGUE,
    RAM_MINIMA_BYTES,
    DISCO_MINIMO_BYTES,
    DISCO_RECOMENDADO_BYTES,
    PUERTOS_WEB,
    CONTENIDO_CADDYFILE,
    esSistemaPreparable,
    evaluarPreflight,
    parsearMemoriaTotalBytes,
    parsearDiscoLibreBytes,
    parsearPuertosEscuchando,
    interpretarEstadoContenedor,
    accionContenedor,
    argumentosContenedorCaddy,
    inspeccionarServidor,
    ejecutarPasoPreparacion
};
