# Bloque 7 — Endurecimiento de pruebas (regresión ampliada)

Fecha: 2026-11-14
Estado: **completado**. No se cambió comportamiento funcional; solo se añadieron pruebas
de regresión y se verificaron todas las suites.

## 1. Objetivo

Cerrar los huecos de cobertura de los Bloques 1–6 y comprobar que el hardening no rompió
ningún contrato existente. En concreto:

- que el confinamiento de rutas se cumple en la cadena HTTP real, no solo en unitarias;
- que el estado online que consume el frontend es coherente;
- que la carrera refresh/heartbeat cubre también el caso de refresh rechazado con 401;
- que la unidad systemd endurecida conserva las funciones y no introduce directivas
  incompatibles.

## 2. Pruebas añadidas

### Bloque 1 — Path Traversal

`backend/tests/integration/file-path-route.test.js` (nuevo, 5 pruebas):

- sin autenticación, las 10 rutas de archivos responden 401;
- con autenticación pero sin sesión administrativa, responden 401;
- con sesión administrativa, `..` responde `400 { code: "INVALID_PATH" }` en las 10 rutas;
- un NUL responde `400 INVALID_PATH`;
- una ruta válida llega al controlador y crea el comando o la transferencia (`201`).

Cubre las 8 rutas `files/*` y las 2 de transferencias (`/api/transfers/:id/download` y
`/api/transfers/:id/upload`).

### Bloque 2 — Carrera refresh/heartbeat

`serverhub-agent/tests/heartbeat-race.test.js` (+1 prueba):

- si la renovación en curso se rechaza con 401 y el token sigue siendo el viejo, el agente
  se da de baja. Antes solo se cubría el rechazo por red (que no da de baja) y el 401
  directo del heartbeat.

### Bloque 5 — Estado online

`backend/tests/integration/online-status.test.js` (+ aserción):

- tras el heartbeat, `getServers()` —el servicio que consume el frontend— devuelve el
  servidor con `status: "online"`, no solo la columna en base de datos.

### Bloque 6 — Privilegios

`serverhub-agent/tests/linux-install.test.js` (+1 prueba):

- exige `NoNewPrivileges`, `ProtectKernelTunables`, `ProtectKernelModules`,
  `ProtectControlGroups`, `ProtectClock`, `ProtectHostname`,
  `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK` y `UMask=0022`;
- prohíbe `ProtectSystem=strict`, `ProtectHome=yes` y `PrivateTmp=yes`.

## 3. Resultados completos

| Suite | Antes | Ahora | Resultado |
|---|---|---|---|
| Agente (`npm test`) | 80 | **82** | 79 pass, 3 skip, 0 fail |
| Backend unitarias | 158 | **158** | 158 pass, 0 fail |
| Backend integración (`--test-concurrency=1`) | 360 | **365** | 365 pass, 0 fail |
| Backend E2E (`npm run test:e2e`) | 81 | **81** | 81/81 |
| Agente E2E (`npm run test:e2e`) | 12 | **12** | 12/12 |
| Frontend (`npm test`) | 17 | **17** | 17 pass, 0 fail |
| Frontend lint | 0/0 | **0/0** | sin errores ni warnings |
| Frontend build | OK | **OK** | 82 módulos, 792 ms |
| `lint:comments` | OK | **OK** | 18 ficheros, ningún bloque > 12 líneas |

Los 3 skip del agente son los mismos de siempre: pruebas que requieren symlinks o permisos
POSIX y se omiten en Windows.

## 4. Cobertura por hallazgo

| Hallazgo | Prueba que lo fija |
|---|---|
| R-01 Path Traversal | unitarias de `path-safety` + `file-path-security` + `file-path-route` (HTTP) |
| H-06 carrera refresh/heartbeat | `heartbeat-race.test.js` (6 pruebas) |
| H-09 falta DECOMMISSION | `decommission-command.test.js` + ruta HTTP en `server-routes.test.js` |
| H-04 HTML/stack trace | `http-error-contract.test.js` |
| H-05 500 al repetir clave | `registration-key-route.test.js` (409/404/201) |
| H-07 email sin SMTP | `notification-channels.test.js` (503) |
| H-01 estado online | `online-status.test.js` + aserción sobre `getServers()` |
| Privilegios | `linux-install.test.js` (directivas de systemd) |

## 5. Riesgos y límites de esta validación

- **No se validó systemd en runtime**: este entorno no tiene Hyper-V ni WSL. Las pruebas
  confirman el contenido de la unidad, no que las directivas arranquen en Ubuntu. Queda
  pendiente el plan de la sección 6 del informe del Bloque 6.
- **No se ejecutó la UI en navegador**: el frontend se validó con tests, lint y build; no
  con Chrome real en esta sesión.
- **`checkOfflineAgents` sigue necesitando serie**: la integración se ejecuta con
  `--test-concurrency=1` porque comparte base y hace limpiezas globales. No es una
  regresión, es una restricción conocida del entorno de pruebas.
- **E2E usa la base de pruebas**: `e2e-validacion.js` y `e2e-agente.js` llaman a
  `verifyTestConnection`, así que no tocan datos de producción.

## 6. Lo que este bloque NO hace

- No cambia comandos, rutas, contratos ni comportamiento funcional.
- No añade dependencias.
- No publica la versión 1.0.2 del agente.
