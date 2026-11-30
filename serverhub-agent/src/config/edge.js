const path =
    require("path");

const RED_EDGE =
    "serverhub-edge";
const CONTENEDOR_CADDY =
    "serverhub-caddy";
const RUTA_CADDY =
    "/opt/serverhub/caddy";
const IMAGEN_CADDY =
    "caddy:2-alpine";
const CONTENIDO_CADDYFILE =
    `:80 {\n` +
    `    respond "ServerHub edge listo" 200\n` +
    `}\n\n` +
    `https://localhost {\n` +
    `    tls internal\n` +
    `    respond "ServerHub edge listo" 200\n` +
    `}\n`;

module.exports = {
    RED_EDGE,
    CONTENEDOR_CADDY,
    RUTA_CADDY,
    IMAGEN_CADDY,
    CONTENIDO_CADDYFILE,
    ARCHIVO_CADDYFILE:
        path.join(
            RUTA_CADDY,
            "Caddyfile"
        ),
    ARCHIVO_RUTAS:
        path.join(
            RUTA_CADDY,
            "routes.json"
        ),
    ARCHIVO_CADDYFILE_BACKUP:
        path.join(
            RUTA_CADDY,
            "Caddyfile.bak"
        )
};
