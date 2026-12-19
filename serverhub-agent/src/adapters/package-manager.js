const {
    crearComando
} = require(
    "../utils/command.util"
);

/*
 * Las actualizaciones e instalaciones de paquetes descargan cientos de MB.
 * Con un espejo lento superan los 20 minutos del limite por defecto (visto
 * con dnf en Fedora: 561 MB a ~110 KiB/s). Se les da una hora, ajustable por
 * entorno sin publicar otra version.
 */
const PAQUETES_TIMEOUT_MS =
    (Number(
        process.env.SERVERHUB_PACKAGE_TIMEOUT_MS
    ) ||
        60 * 60 * 1000);

function comandoPaquete(ficha) {

    return crearComando({
        timeoutMs: PAQUETES_TIMEOUT_MS,
        ...ficha
    });

}

/**
 * Familias donde el agente sabe instalar con un gestor conocido.
 * El resto se rechaza en el preflight en vez de intentar comandos
 * a ciegas.
 */
const FAMILIAS_APT = new Set([
    "ubuntu",
    "debian",
    "linux-mint",
    "pop-os",
    "kali",
    "raspberry-pi-os"
]);

const FAMILIAS_DNF = new Set([
    "fedora",
    "rocky",
    "almalinux",
    "centos",
    "rhel"
]);

/**
 * Distribucion que usa el repositorio oficial de Docker. No todas
 * las familias tienen repositorio propio; las derivadas reutilizan
 * el de su base.
 */
const DISTRO_DOCKER = {
    "ubuntu": "ubuntu",
    "debian": "debian",
    "linux-mint": "ubuntu",
    "pop-os": "ubuntu",
    "kali": "debian",
    "raspberry-pi-os": "debian",
    "fedora": "fedora",
    "rocky": "centos",
    "almalinux": "centos",
    "centos": "centos",
    "rhel": "rhel"
};

const PAQUETES_DOCKER = [
    "docker-ce",
    "docker-ce-cli",
    "containerd.io",
    "docker-buildx-plugin",
    "docker-compose-plugin"
];

/*
 * En Ubuntu 24.04+ apt intenta bajar privilegios al usuario _apt y en
 * el servicio puede fallar con EPERM ("seteuid 42 failed"). Fijar la
 * sandbox de apt a root deja la actualizacion funcionando con el mismo
 * resultado que el gestor interactivo.
 */
const OPCIONES_APT_ROOT = [
    "-o",
    "APT::Sandbox::User=root"
];

/**
 * Traduce la arquitectura de Node a la que espera el repositorio.
 */
function mapearArquitecturaDocker(arch) {

    const mapa = {
        x64: "amd64",
        arm64: "arm64",
        arm: "armhf",
        ppc64le: "ppc64le",
        s390x: "s390x"
    };

    return mapa[arch] || arch;

}

function gestorDeFamilia(family) {

    if (FAMILIAS_APT.has(family)) {
        return "apt";
    }

    if (FAMILIAS_DNF.has(family)) {
        return "dnf";
    }

    return null;

}

function crearPlanActualizacion(family) {

    const gestor =
        gestorDeFamilia(family);

    if (gestor === "apt") {

        return [
            comandoPaquete({
                id: "apt-update",
                descripcion: "Actualizar índice de paquetes",
                comando: "apt-get",
                args: ["update", ...OPCIONES_APT_ROOT],
                env: {
                    DEBIAN_FRONTEND:
                        "noninteractive"
                }
            }),
            comandoPaquete({
                id: "apt-upgrade",
                descripcion: "Actualizar paquetes instalados",
                comando: "apt-get",
                args: [
                    "-y",
                    "-o",
                    "Dpkg::Options::=--force-confdef",
                    "-o",
                    "Dpkg::Options::=--force-confold",
                    ...OPCIONES_APT_ROOT,
                    "upgrade"
                ],
                env: {
                    DEBIAN_FRONTEND:
                        "noninteractive",
                    NEEDRESTART_MODE: "a"
                }
            })
        ];

    }

    if (gestor === "dnf") {

        return [
            comandoPaquete({
                id: "dnf-upgrade",
                descripcion: "Actualizar paquetes instalados",
                comando: "dnf",
                args: [
                    "-y",
                    "upgrade",
                    "--refresh"
                ]
            })
        ];

    }

    return [];

}

/**
 * Docker solo esta operativo si existen el cliente y el plugin de
 * Compose. Tener el binario sin Compose rompe la Fase 4.
 */
function dockerOperativo({
    version,
    compose
}) {

    const textoVersion =
        String(version || "");

    const textoCompose =
        String(compose || "");

    return (
        /docker version/i.test(textoVersion) &&
        /docker compose version/i.test(
            textoCompose
        )
    );

}

/**
 * Fedora 41+ usa dnf5, donde config-manager ya no acepta --add-repo:
 * la sintaxis es `dnf config-manager addrepo --from-repofile=<url>`
 * y el subcomando lo aporta dnf5-plugins. dnf4 (Fedora <= 40,
 * Rocky/Alma/CentOS/RHEL) mantiene --add-repo con dnf-plugins-core.
 */
function usaDnf5(family, codename, release) {

    if (family !== "fedora") {
        return false;
    }

    // systeminformation devuelve release="45" y codename="Forty Five"
    // en Fedora; se acepta codename numerico para pruebas y llamadas
    // directas, y release como fuente principal en ejecucion real.
    const version =
        Number.parseInt(release, 10) ||
        Number.parseInt(codename, 10);

    return Number.isFinite(version) && version >= 41;

}

function crearPlanDocker({
    family,
    codename,
    release,
    architecture
}) {

    const gestor =
        gestorDeFamilia(family);

    const distro =
        DISTRO_DOCKER[family];

    if (!gestor || !distro) {

        return {
            soportado: false,
            motivo:
                "Distribución sin repositorio oficial de Docker en ServerHub",
            pasos: [],
            archivoRepo: null
        };

    }

    const arch =
        mapearArquitecturaDocker(
            architecture || "x64"
        );

    if (gestor === "apt") {

        if (!codename) {

            return {
                soportado: false,
                motivo:
                    "No se pudo determinar el codename de la distribución",
                pasos: [],
                archivoRepo: null
            };

        }

        const clave =
            `/etc/apt/keyrings/docker.asc`;

        return {
            soportado: true,
            motivo: null,
            archivoRepo: {
                ruta:
                    "/etc/apt/sources.list.d/docker.list",
                contenido:
                    `deb [arch=${arch} signed-by=${clave}] ` +
                    `https://download.docker.com/linux/${distro} ` +
                    `${codename} stable\n`
            },
            pasos: [
                comandoPaquete({
                    descripcion:
                        "Instalar dependencias del repositorio",
                    comando: "apt-get",
                    args: [
                        "install",
                        "-y",
                        "ca-certificates",
                        "curl",
                        "gnupg",
                        ...OPCIONES_APT_ROOT
                    ],
                    env: {
                        DEBIAN_FRONTEND:
                            "noninteractive"
                    }
                }),
                comandoPaquete({
                    descripcion:
                        "Crear directorio de llaves APT",
                    comando: "install",
                    args: [
                        "-m",
                        "0755",
                        "-d",
                        "/etc/apt/keyrings"
                    ]
                }),
                comandoPaquete({
                    descripcion:
                        "Descargar llave oficial de Docker",
                    comando: "curl",
                    args: [
                        "-fsSL",
                        `https://download.docker.com/linux/${distro}/gpg`,
                        "-o",
                        clave
                    ]
                }),
                comandoPaquete({
                    descripcion:
                        "Hacer legible la llave de Docker",
                    comando: "chmod",
                    args: [
                        "a+r",
                        clave
                    ]
                }),
                comandoPaquete({
                    id: "apt-update-docker",
                    descripcion:
                        "Actualizar índice tras añadir Docker",
                    comando: "apt-get",
                    args: ["update", ...OPCIONES_APT_ROOT],
                    env: {
                        DEBIAN_FRONTEND:
                            "noninteractive"
                    }
                }),
                comandoPaquete({
                    id: "apt-install-docker",
                    descripcion:
                        "Instalar Docker CE y Compose",
                    comando: "apt-get",
                    args: [
                        "install",
                        "-y",
                        ...PAQUETES_DOCKER,
                        ...OPCIONES_APT_ROOT
                    ],
                    env: {
                        DEBIAN_FRONTEND:
                            "noninteractive"
                    }
                })
            ]
        };

    }

    const dnf5 =
        usaDnf5(family, codename, release);

    const repoDocker =
        `https://download.docker.com/linux/${distro}/docker-ce.repo`;

    return {
        soportado: true,
        motivo: null,
        archivoRepo: null,
        pasos: [
            comandoPaquete({
                descripcion:
                    "Instalar soporte de repositorios DNF",
                comando: "dnf",
                args: [
                    "-y",
                    "install",
                    dnf5
                        ? "dnf5-plugins"
                        : "dnf-plugins-core"
                ]
            }),
            comandoPaquete({
                descripcion:
                    "Añadir repositorio oficial de Docker",
                comando: "dnf",
                args: dnf5
                    ? [
                        "config-manager",
                        "addrepo",
                        `--from-repofile=${repoDocker}`
                    ]
                    : [
                        "config-manager",
                        "--add-repo",
                        repoDocker
                    ]
            }),
            comandoPaquete({
                id: "dnf-install-docker",
                descripcion:
                    "Instalar Docker CE y Compose",
                comando: "dnf",
                args: [
                    "-y",
                    "install",
                    ...PAQUETES_DOCKER
                ]
            })
        ]
    };

}

/**
 * `needs-restarting -r` devuelve 1 cuando hace falta reiniciar.
 * En APT el aviso es la existencia de un fichero.
 */
function interpretarNecesitaReinicio(
    family,
    {
        existeFichero = false,
        salida = "",
        code = 0
    } = {}
) {

    if (gestorDeFamilia(family) === "apt") {
        return Boolean(existeFichero);
    }

    if (code === 1) {
        return true;
    }

    const texto =
        String(salida).toLowerCase();

    if (
        texto.includes("not required") ||
        texto.includes("no reboot")
    ) {
        return false;
    }

    return texto.includes("reboot is required");

}

module.exports = {
    FAMILIAS_APT,
    FAMILIAS_DNF,
    PAQUETES_DOCKER,
    gestorDeFamilia,
    mapearArquitecturaDocker,
    crearPlanActualizacion,
    crearPlanDocker,
    dockerOperativo,
    interpretarNecesitaReinicio
};
