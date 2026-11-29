const {
    crearComando
} = require(
    "../utils/command.util"
);

const PUERTO_MIN = 1;
const PUERTO_MAX = 65535;

function puertoValido(puerto) {

    return (
        Number.isInteger(puerto) &&
        puerto >= PUERTO_MIN &&
        puerto <= PUERTO_MAX
    );

}

/**
 * El puerto real de SSH manda: si el servidor escucha en 2222,
 * habilitar solo el 22 deja al usuario fuera en cuanto se activa
 * el firewall. Se prefiere `sshd -T` porque incluye valores por
 * defecto y ficheros incluidos; el fichero queda como respaldo.
 */
function parsearPuertoSsh({
    salidaSshdT = "",
    contenidoConfig = "",
    porDefecto = 22
} = {}) {

    const lineasT =
        String(salidaSshdT)
            .split(/\r?\n/);

    for (const linea of lineasT) {

        const match =
            linea.match(/^\s*port\s+(\d+)\s*$/i);

        if (!match) {
            continue;
        }

        const puerto = Number(match[1]);

        if (puertoValido(puerto)) {
            return puerto;
        }

    }

    const lineasConfig =
        String(contenidoConfig)
            .split(/\r?\n/);

    for (const linea of lineasConfig) {

        const limpia =
            linea.replace(/#.*$/, "").trim();

        const match =
            limpia.match(/^Port\s+(\d+)$/i);

        if (!match) {
            continue;
        }

        const puerto = Number(match[1]);

        if (puertoValido(puerto)) {
            return puerto;
        }

    }

    return puertoValido(porDefecto)
        ? porDefecto
        : 22;

}

function parsearEstadoUfw(salida) {

    const texto = String(salida || "");

    const activo =
        /status:\s*active/i.test(texto);

    const reglas = new Set();

    for (const linea of texto.split(/\r?\n/)) {

        const limpia = linea.trim();

        if (!limpia || /^to\s+/i.test(limpia)) {
            continue;
        }

        /**
         * Solo la columna Action de la tabla usa ALLOW en
         * mayusculas. La linea "Default: ... allow ..." no debe
         * confundirse con una regla.
         */
        const match =
            limpia.match(
                /^(\S+)\s+ALLOW\b/
            );

        if (!match) {
            continue;
        }

        reglas.add(
            match[1].trim()
        );

    }

    return {
        activo,
        reglas: [...reglas]
    };

}

function parsearEstadoFirewalld(salida) {

    const texto = String(salida || "");

    let activo = false;
    const servicios = new Set();
    const puertos = new Set();

    for (const linea of texto.split(/\r?\n/)) {

        const limpia = linea.trim();

        if (/^services:\s*/i.test(limpia)) {

            activo = true;

            limpia
                .replace(/^services:\s*/i, "")
                .split(/\s+/)
                .filter(Boolean)
                .forEach(
                    servicio =>
                        servicios.add(servicio)
                );

            continue;

        }

        if (/^ports:\s*/i.test(limpia)) {

            limpia
                .replace(/^ports:\s*/i, "")
                .split(/\s+/)
                .filter(Boolean)
                .forEach(
                    puerto =>
                        puertos.add(puerto)
                );

        }

    }

    return {
        activo,
        servicios: [...servicios],
        puertos: [...puertos]
    };

}

/**
 * En APT manda ufw; en DNF, firewalld. Si la deteccion por
 * familia no encuentra el binario, se usa el que exista.
 */
function elegirGestorFirewall({
    family,
    tieneUfw = false,
    tieneFirewalld = false
} = {}) {

    if (tieneFirewalld && tieneUfw) {

        return family === "fedora" ||
            family === "rocky" ||
            family === "almalinux" ||
            family === "centos" ||
            family === "rhel"
            ? "firewalld"
            : "ufw";

    }

    if (tieneFirewalld) {
        return "firewalld";
    }

    if (tieneUfw) {
        return "ufw";
    }

    return esFamiliaDnf(family)
        ? "firewalld"
        : "ufw";

}

function esFamiliaDnf(family) {

    return (
        family === "fedora" ||
        family === "rocky" ||
        family === "almalinux" ||
        family === "centos" ||
        family === "rhel"
    );

}

function planUfw({
    puertoSsh,
    puertosWeb,
    estado
}) {

    const pasos = [];

    if (!estado.instalado) {

        pasos.push(
            crearComando({
                descripcion:
                    "Instalar UFW",
                comando: "apt-get",
                args: [
                    "install",
                    "-y",
                    "ufw"
                ],
                env: {
                    DEBIAN_FRONTEND:
                        "noninteractive"
                }
            })
        );

    }

    pasos.push(
        crearComando({
            descripcion:
                "Denegar tráfico entrante por defecto",
            comando: "ufw",
            args: [
                "--force",
                "default",
                "deny",
                "incoming"
            ]
        }),
        crearComando({
            descripcion:
                "Permitir tráfico saliente",
            comando: "ufw",
            args: [
                "--force",
                "default",
                "allow",
                "outgoing"
            ]
        })
    );

    const reglas =
        new Set(estado.reglas || []);

    const puertos =
        [...new Set([
            puertoSsh,
            ...puertosWeb
        ])]
            .filter(puertoValido);

    for (const puerto of puertos) {

        const clave = `${puerto}/tcp`;

        if (reglas.has(clave)) {
            continue;
        }

        pasos.push(
            crearComando({
                id: `ufw-allow-${puerto}`,
                descripcion:
                    `Permitir TCP ${puerto}`,
                comando: "ufw",
                args: [
                    "allow",
                    clave
                ]
            })
        );

    }

    /**
     * Las reglas se añaden antes de habilitar: si se habilitara
     * primero, el corte de SSH podria dejar la sesion a medias.
     */
    if (!estado.activo) {

        pasos.push(
            crearComando({
                descripcion:
                    "Activar UFW",
                comando: "ufw",
                args: [
                    "--force",
                    "enable"
                ]
            })
        );

    }

    pasos.push(
        crearComando({
            descripcion:
                "Leer reglas de UFW",
            comando: "ufw",
            args: ["status"],
            silencioso: true
        })
    );

    return pasos;

}

function planFirewalld({
    puertoSsh,
    puertosWeb,
    estado
}) {

    const pasos = [];

    if (!estado.instalado) {

        pasos.push(
            crearComando({
                descripcion:
                    "Instalar firewalld",
                comando: "dnf",
                args: [
                    "-y",
                    "install",
                    "firewalld"
                ]
            }),
            crearComando({
                descripcion:
                    "Activar firewalld",
                comando: "systemctl",
                args: [
                    "enable",
                    "--now",
                    "firewalld"
                ]
            })
        );

    } else if (!estado.activo) {

        /**
         * firewalld puede estar instalado y detenido. Sin el
         * demonio, --permanent no se puede aplicar.
         */
        pasos.push(
            crearComando({
                descripcion:
                    "Arrancar firewalld",
                comando: "systemctl",
                args: [
                    "enable",
                    "--now",
                    "firewalld"
                ]
            })
        );

    }

    const servicios =
        new Set(estado.servicios || []);

    const puertos =
        new Set(estado.puertos || []);

    const cambios = [];

    if (puertoSsh === 22) {

        if (!servicios.has("ssh")) {
            cambios.push("--add-service=ssh");
        }

    } else {

        const regla = `${puertoSsh}/tcp`;

        if (!puertos.has(regla)) {
            cambios.push(`--add-port=${regla}`);
        }

    }

    for (const puerto of puertosWeb) {

        const servicio =
            puerto === 80
                ? "http"
                : puerto === 443
                    ? "https"
                    : null;

        if (servicio) {

            if (!servicios.has(servicio)) {
                cambios.push(
                    `--add-service=${servicio}`
                );
            }

            continue;

        }

        const regla = `${puerto}/tcp`;

        if (!puertos.has(regla)) {
            cambios.push(
                `--add-port=${regla}`
            );
        }

    }

    for (const cambio of cambios) {

        pasos.push(
            crearComando({
                id: `firewalld-${cambio}`,
                descripcion:
                    `Aplicar ${cambio}`,
                comando: "firewall-cmd",
                args: [
                    "--permanent",
                    cambio
                ]
            })
        );

    }

    if (cambios.length > 0) {

        pasos.push(
            crearComando({
                descripcion:
                    "Recargar firewalld",
                comando: "firewall-cmd",
                args: ["--reload"]
            })
        );

    }

    pasos.push(
        crearComando({
            descripcion:
                "Leer reglas de firewalld",
            comando: "firewall-cmd",
            args: ["--list-all"],
            silencioso: true
        })
    );

    return pasos;

}

function crearPlanFirewall({
    gestor,
    puertoSsh,
    puertosWeb = [80, 443],
    estado = {}
}) {

    if (!puertoValido(puertoSsh)) {

        return {
            soportado: false,
            motivo:
                "Puerto SSH no válido",
            pasos: []
        };

    }

    if (gestor === "ufw") {

        return {
            soportado: true,
            motivo: null,
            pasos: planUfw({
                puertoSsh,
                puertosWeb,
                estado
            })
        };

    }

    if (gestor === "firewalld") {

        return {
            soportado: true,
            motivo: null,
            pasos: planFirewalld({
                puertoSsh,
                puertosWeb,
                estado
            })
        };

    }

    return {
        soportado: false,
        motivo: "Gestor de firewall no soportado",
        pasos: []
    };

}

module.exports = {
    parsearPuertoSsh,
    parsearEstadoUfw,
    parsearEstadoFirewalld,
    elegirGestorFirewall,
    crearPlanFirewall
};
