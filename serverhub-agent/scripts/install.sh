#!/usr/bin/env bash
#
# Instala ServerHub Agent como servicio systemd.
#
# Uso: sudo bash ./scripts/install.sh --api-url http://servidor:3000 \
#        --registration-key SHUB-XXXX-XXXX
#
set -euo pipefail

SERVICE_NAME="serverhub-agent"
INSTALL_DIR="/opt/serverhub-agent"
STATE_DIR="/var/lib/serverhub"
SERVICE_USER="root"
API_URL=""
API_FALLBACK_URLS=""
REGISTRATION_KEY=""
INSTALAR_NODE=1

uso() {

    cat <<'AYUDA'
Uso: sudo bash ./scripts/install.sh [opciones]

  --api-url URL             URL del backend (escribe config.json)
  --api-fallback-url URL    URL alternativa si la principal no responde
                            (repetible; se guarda en apiFallbackUrls)
  --registration-key CLAVE  Registra el agente tras instalar
  --install-dir RUTA        Destino del codigo (por defecto /opt/serverhub-agent)
  --state-dir RUTA          Datos y credenciales (por defecto /var/lib/serverhub)
  --user USUARIO            Usuario del servicio (por defecto root)
  --no-node-install         No instalar Node.js si falta (falla en su lugar)
  -h, --help                Muestra esta ayuda

Si falta Node.js 18 o superior, el instalador lo instala solo: usa el
repositorio oficial de Node.js y, si no esta disponible, el paquete de
la distribucion.

Sin --registration-key el servicio se instala y se habilita, pero no
se arranca: primero hay que registrar el agente.
AYUDA

}

while [[ $# -gt 0 ]]; do

    case "$1" in

        --api-url)
            [[ $# -ge 2 ]] || { uso; exit 1; }
            API_URL="$2"
            shift 2
            ;;

        --registration-key)
            [[ $# -ge 2 ]] || { uso; exit 1; }
            REGISTRATION_KEY="$2"
            shift 2
            ;;

        --api-fallback-url)
            [[ $# -ge 2 ]] || { uso; exit 1; }
            API_FALLBACK_URLS+="$2"$'\n'
            shift 2
            ;;

        --install-dir)
            [[ $# -ge 2 ]] || { uso; exit 1; }
            INSTALL_DIR="$2"
            shift 2
            ;;

        --state-dir)
            [[ $# -ge 2 ]] || { uso; exit 1; }
            STATE_DIR="$2"
            shift 2
            ;;

        --user)
            [[ $# -ge 2 ]] || { uso; exit 1; }
            SERVICE_USER="$2"
            shift 2
            ;;

        --no-node-install)
            INSTALAR_NODE=0
            shift
            ;;

        -h|--help)
            uso
            exit 0
            ;;

        *)
            echo "Opcion desconocida: $1" >&2
            uso >&2
            exit 1
            ;;

    esac

done

if [[ $EUID -ne 0 ]]; then
    echo "Ejecuta el instalador como root (sudo)." >&2
    exit 1
fi

if ! command -v systemctl >/dev/null 2>&1; then
    echo "systemd no esta disponible en este sistema." >&2
    exit 1
fi

# Node.js: el agente lo necesita, pero el usuario no tiene por que
# saberlo. Se instala solo cuando falta y se avisa de lo que se hace.

NODE_MIN_MAJOR=18
NODE_INSTALL_MAJOR=22

gestor_paquetes() {

    if command -v apt-get >/dev/null 2>&1; then
        echo "apt"
    elif command -v dnf >/dev/null 2>&1; then
        echo "dnf"
    elif command -v yum >/dev/null 2>&1; then
        echo "yum"
    elif command -v zypper >/dev/null 2>&1; then
        echo "zypper"
    else
        echo ""
    fi

}

node_valido() {

    local bin mayor

    bin="$(command -v node || true)"

    if [[ -z "$bin" ]]; then
        return 1
    fi

    mayor="$(

        "$bin" -p 'process.versions.node.split(".")[0]' \
            2>/dev/null || echo 0

    )"

    [[ -n "$mayor" ]] || return 1

    (( mayor >= NODE_MIN_MAJOR ))

}

descargar() {

    local url="$1" destino="$2"

    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$url" -o "$destino"
    elif command -v wget >/dev/null 2>&1; then
        wget -qO "$destino" "$url"
    else
        echo "Aviso: no hay curl ni wget para descargar Node.js." >&2
        return 1
    fi

}

instalar_node() {

    local gestor="$1" script

    echo "Node.js ${NODE_MIN_MAJOR}+ no encontrado: instalando Node.js ${NODE_INSTALL_MAJOR}..."

    script="$(mktemp)"

    if [[ "$gestor" == "apt" ]]; then

        if descargar \
            "https://deb.nodesource.com/setup_${NODE_INSTALL_MAJOR}.x" \
            "$script"
        then
            bash "$script" || true
            apt-get install -y nodejs || true
        fi

    else

        if descargar \
            "https://rpm.nodesource.com/setup_${NODE_INSTALL_MAJOR}.x" \
            "$script"
        then
            bash "$script" || true
            "$gestor" install -y nodejs || true
        fi

    fi

    rm -f "$script"

    hash -r

    if node_valido; then
        return 0
    fi

    echo "Aviso: el repositorio oficial no dejo una version valida." >&2
    echo "Probando el paquete Node.js de la distribucion..." >&2

    if [[ "$gestor" == "apt" ]]; then
        apt-get update -y || true
    else
        "$gestor" module enable -y "nodejs:${NODE_INSTALL_MAJOR}" || true
    fi

    "$gestor" install -y nodejs || true

    hash -r

    node_valido

}

if ! node_valido; then

    if [[ "$INSTALAR_NODE" -ne 1 ]]; then

        echo "No se encontro Node.js ${NODE_MIN_MAJOR}+ y se pidio no instalarlo." >&2
        echo "Instala Node.js ${NODE_MIN_MAJOR}+ y vuelve a ejecutar." >&2
        exit 1

    fi

    GESTOR="$(gestor_paquetes)"

    if [[ -z "$GESTOR" ]]; then

        echo "No se reconoce el gestor de paquetes de este sistema." >&2
        echo "Instala Node.js ${NODE_MIN_MAJOR}+ manualmente y vuelve a ejecutar." >&2
        exit 1

    fi

    if ! instalar_node "$GESTOR"; then

        echo "No se pudo instalar Node.js ${NODE_MIN_MAJOR}+ automaticamente." >&2
        exit 1

    fi

fi

NODE_BIN="$(command -v node)"

NPM_BIN="$(command -v npm || true)"

if [[ -z "$NPM_BIN" ]]; then
    echo "Node.js esta instalado pero falta npm." >&2
    exit 1
fi

if [[ "$SERVICE_USER" != "root" ]]; then
    echo "Aviso: el agente administra servicios y archivos del sistema." >&2
    echo "Con el usuario $SERVICE_USER esas operaciones pueden fallar." >&2
fi

AGENT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "$AGENT_DIR" == "$INSTALL_DIR" ]]; then
    echo "Ejecuta el instalador desde el repositorio, no desde $INSTALL_DIR." >&2
    exit 1
fi

if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then

    useradd \
        --system \
        --user-group \
        --home-dir "$STATE_DIR" \
        --create-home \
        --shell /usr/sbin/nologin \
        "$SERVICE_USER"

fi

SERVICE_GROUP="$(id -gn "$SERVICE_USER")"

# Copiar encima de un proceso vivo deja el servicio con el codigo
# viejo hasta el siguiente reinicio. Se para y se vuelve a
# arrancar al final si ya estaba activo o reintentando.
ESTABA_ACTIVO=0
ESTADO_SERVICIO="$(systemctl is-active "$SERVICE_NAME" 2>/dev/null || true)"

if [[ "$ESTADO_SERVICIO" == "active" || "$ESTADO_SERVICIO" == "activating" ]]; then
    ESTABA_ACTIVO=1
    systemctl stop "$SERVICE_NAME"
fi

install -d -m 0755 "$INSTALL_DIR"

install -d \
    -m 0750 \
    -o "$SERVICE_USER" \
    -g "$SERVICE_GROUP" \
    "$STATE_DIR"

tar \
    -C "$AGENT_DIR" \
    --exclude=node_modules \
    --exclude=src/logs \
    --exclude=src/runtime \
    --exclude=.git \
    -cf - . |
    tar -C "$INSTALL_DIR" -xf -

chown -R root:root "$INSTALL_DIR"

install -d \
    -m 0750 \
    -o "$SERVICE_USER" \
    -g "$SERVICE_GROUP" \
    "$INSTALL_DIR/src/logs" \
    "$INSTALL_DIR/src/runtime"

cd "$INSTALL_DIR"

if [[ -f package-lock.json ]]; then
    "$NPM_BIN" ci --omit=dev --no-audit --no-fund
else
    "$NPM_BIN" install --omit=dev --no-audit --no-fund
fi

if [[ -n "$API_URL" ]]; then

    SERVERHUB_FALLBACK_URLS="$API_FALLBACK_URLS" \
    "$NODE_BIN" -e '
        const fs = require("fs");
        const ruta = process.argv[1];
        const config = JSON.parse(fs.readFileSync(ruta, "utf8"));
        config.apiUrl = process.argv[2];

        const fallbacks =
            String(process.env.SERVERHUB_FALLBACK_URLS || "")
                .split("\n")
                .map(url => url.trim())
                .filter(Boolean);

        if (fallbacks.length > 0) {
            config.apiFallbackUrls = fallbacks;
        } else if (!Array.isArray(config.apiFallbackUrls)) {
            config.apiFallbackUrls = [];
        }

        fs.writeFileSync(
            ruta,
            JSON.stringify(config, null, 4) + "\n"
        );
    ' "$INSTALL_DIR/src/config/config.json" "$API_URL"

    chown root:root "$INSTALL_DIR/src/config/config.json"

fi

UNIT_FILE="/etc/systemd/system/${SERVICE_NAME}.service"

sed \
    -e "s|@SERVICE_USER@|$SERVICE_USER|g" \
    -e "s|@SERVICE_GROUP@|$SERVICE_GROUP|g" \
    -e "s|@INSTALL_DIR@|$INSTALL_DIR|g" \
    -e "s|@STATE_DIR@|$STATE_DIR|g" \
    -e "s|@NODE_BIN@|$NODE_BIN|g" \
    "$AGENT_DIR/systemd/${SERVICE_NAME}.service" \
    > "$UNIT_FILE"

chmod 0644 "$UNIT_FILE"

systemctl daemon-reload
systemctl enable "$SERVICE_NAME"

como_servicio() {

    if command -v runuser >/dev/null 2>&1; then

        runuser -u "$SERVICE_USER" -- "$@"

    else

        local comando
        comando="$(printf '%q ' "$@")"
        su -s /bin/sh -c "$comando" "$SERVICE_USER"

    fi

}

if [[ -n "$REGISTRATION_KEY" ]]; then

    como_servicio \
        env \
        SERVERHUB_CREDENTIALS_PATH="$STATE_DIR/credentials.json" \
        "$NODE_BIN" -e '
            const { registerAgent } =
                require(process.argv[1]);

            registerAgent(process.argv[2])
                .then(() => process.exit(0))
                .catch((error) => {
                    console.error(error.message);
                    process.exit(1);
                });
        ' \
        "$INSTALL_DIR/src/services/register.service.js" \
        "$REGISTRATION_KEY"

    chown \
        "$SERVICE_USER:$SERVICE_GROUP" \
        "$STATE_DIR/credentials.json"

    chmod 0600 \
        "$STATE_DIR/credentials.json"

    systemctl restart "$SERVICE_NAME"

    echo "Agente registrado y servicio iniciado."

else

    if [[ "$ESTABA_ACTIVO" -eq 1 ]]; then

        systemctl restart "$SERVICE_NAME"

        echo
        echo "Servicio reiniciado con la version instalada."

    else

        echo
        echo "Servicio instalado y habilitado, pero sin arrancar."
        echo "Registra el agente y arrancalo con:"
        echo
        echo "  sudo -u $SERVICE_USER env \\"
        echo "    SERVERHUB_CREDENTIALS_PATH=$STATE_DIR/credentials.json \\"
        echo "    $NODE_BIN $INSTALL_DIR/src/index.js SHUB-XXXX-XXXX"
        echo
        echo "Cuando aparezca 'Agente registrado', pulsa Ctrl+C y ejecuta:"
        echo
        echo "  sudo systemctl start $SERVICE_NAME"
        echo

    fi

fi
