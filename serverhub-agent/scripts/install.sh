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
REGISTRATION_KEY=""

uso() {

    cat <<'AYUDA'
Uso: sudo bash ./scripts/install.sh [opciones]

  --api-url URL             URL del backend (escribe config.json)
  --registration-key CLAVE  Registra el agente tras instalar
  --install-dir RUTA        Destino del codigo (por defecto /opt/serverhub-agent)
  --state-dir RUTA          Datos y credenciales (por defecto /var/lib/serverhub)
  --user USUARIO            Usuario del servicio (por defecto root)
  -h, --help                Muestra esta ayuda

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

NODE_BIN="$(command -v node || true)"

if [[ -z "$NODE_BIN" ]]; then
    echo "No se encontro node en PATH." >&2
    exit 1
fi

NPM_BIN="$(command -v npm || true)"

if [[ -z "$NPM_BIN" ]]; then
    echo "No se encontro npm en PATH." >&2
    exit 1
fi

NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"

if (( NODE_MAJOR < 18 )); then
    echo "Se requiere Node.js 18 o superior (hay $("$NODE_BIN" -v))." >&2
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

    "$NODE_BIN" -e '
        const fs = require("fs");
        const ruta = process.argv[1];
        const config = JSON.parse(fs.readFileSync(ruta, "utf8"));
        config.apiUrl = process.argv[2];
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
