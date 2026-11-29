#!/usr/bin/env bash
#
# Instalador de un solo comando.
#
# Uso:
#   curl -fsSL https://panel/api/agent/install.sh | sudo bash -s -- \
#       --api-url https://panel \
#       --registration-key SHUB-XXXX
#
# Descarga la ultima version publicada, comprueba su SHA-256 y
# delega en scripts/install.sh, que es el unico que toca el
# sistema. La firma Ed25519 se comprueba a partir de la primera
# actualizacion, cuando el agente ya tiene la clave fijada.
#
set -euo pipefail

API_URL=""
REGISTRATION_KEY=""
OPCIONES_NODE=()
OPCIONES_API=()

uso() {

    cat <<'AYUDA'
Uso: curl -fsSL URL/api/agent/install.sh | sudo bash -s -- [opciones]

  --api-url URL             URL del panel (obligatoria)
  --api-fallback-url URL    URL alternativa si la principal no responde
  --registration-key CLAVE  Clave de registro del servidor
  --no-node-install         No instalar Node.js si falta
  -h, --help                Muestra esta ayuda

Descarga la ultima version del agente, comprueba su SHA-256 y la
instala como servicio systemd.
AYUDA

}

while [[ $# -gt 0 ]]; do

    case "$1" in

        --api-url)
            [[ $# -ge 2 ]] || { uso >&2; exit 1; }
            API_URL="$2"
            shift 2
            ;;

        --registration-key)
            [[ $# -ge 2 ]] || { uso >&2; exit 1; }
            REGISTRATION_KEY="$2"
            shift 2
            ;;

        --api-fallback-url)
            [[ $# -ge 2 ]] || { uso >&2; exit 1; }
            OPCIONES_API+=(--api-fallback-url "$2")
            shift 2
            ;;

        --no-node-install)
            OPCIONES_NODE+=("--no-node-install")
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
    echo "Ejecuta el comando con sudo." >&2
    exit 1
fi

if [[ -z "$API_URL" ]]; then
    echo "Falta --api-url con la direccion del panel." >&2
    echo "Copia el comando completo desde ServerHub." >&2
    exit 1
fi

for comando in curl tar sha256sum grep awk systemctl; do

    if ! command -v "$comando" >/dev/null 2>&1; then

        echo "Falta el comando '$comando' en este sistema." >&2
        echo "Instalalo y vuelve a ejecutar el comando." >&2
        exit 1

    fi

done

API_URL="${API_URL%/}"

TEMPORAL="$(mktemp -d "${TMPDIR:-/tmp}/serverhub-install-XXXXXX")"

limpiar() {
    rm -rf "$TEMPORAL"
}

trap limpiar EXIT

echo "Consultando la ultima version del agente..."

curl -fsSL \
    "$API_URL/api/agent/bootstrap" \
    -o "$TEMPORAL/bootstrap.json"

# El backend responde JSON compacto con campos fijos. Se extraen
# con sed y se validan antes de usarlos: nada de lo que llegue se
# pasa a un comando sin comprobar su forma.
ARCHIVO="$(

    tr -d '\n' < "$TEMPORAL/bootstrap.json" |
        sed -n 's/.*"file":"\([^"]*\)".*/\1/p'

)"

SHA256="$(

    tr -d '\n' < "$TEMPORAL/bootstrap.json" |
        sed -n 's/.*"sha256":"\([^"]*\)".*/\1/p'

)"

if [[ ! "$ARCHIVO" =~ ^serverhub-agent-[0-9]+\.[0-9]+\.[0-9]+\.tar\.gz$ ]]; then

    echo "El panel no devolvio un paquete valido." >&2
    exit 1

fi

if [[ ! "$SHA256" =~ ^[a-f0-9]{64}$ ]]; then

    echo "El panel no devolvio un SHA-256 valido." >&2
    exit 1

fi

echo "Descargando $ARCHIVO..."

curl -fsSL \
    "$API_URL/api/agent/releases/$ARCHIVO" \
    -o "$TEMPORAL/agente.tar.gz"

CALCULADO="$(

    sha256sum "$TEMPORAL/agente.tar.gz" |
        awk '{ print $1 }'

)"

if [[ "$CALCULADO" != "$SHA256" ]]; then

    echo "El paquete descargado no coincide con lo publicado." >&2
    echo "Esperado: $SHA256" >&2
    echo "Recibido: $CALCULADO" >&2
    exit 1

fi

# Un tar puede traer rutas absolutas o ".." y escribir fuera del
# directorio de extraccion.
if tar -tzf "$TEMPORAL/agente.tar.gz" |
    grep -Eq '(^/|(^|/)\.\.(/|$))'
then

    echo "El paquete contiene rutas no permitidas." >&2
    exit 1

fi

mkdir -p "$TEMPORAL/paquete"

tar -xzf "$TEMPORAL/agente.tar.gz" \
    -C "$TEMPORAL/paquete" \
    --no-same-owner

if [[ ! -f "$TEMPORAL/paquete/scripts/install.sh" ]]; then

    echo "El paquete no incluye el instalador." >&2
    exit 1

fi

echo "Instalando ServerHub Agent..."

ARGUMENTOS=(--api-url "$API_URL")

if [[ -n "$REGISTRATION_KEY" ]]; then
    ARGUMENTOS+=(--registration-key "$REGISTRATION_KEY")
fi

ARGUMENTOS+=("${OPCIONES_API[@]}")
ARGUMENTOS+=("${OPCIONES_NODE[@]}")

bash "$TEMPORAL/paquete/scripts/install.sh" "${ARGUMENTOS[@]}"
