# Informe detallado — Pruebas reales Ubuntu 26.04 y Fedora Server 45

**Proyecto:** ServerHub  
**Campaña:** 2026-12-11 a 2026-12-19  
**Plan seguido:** `docs/plan-pruebas-reales-ubuntu-fedora.md`  
**Evidencia de campo:** `test-evidence/2026-12-11-fedora-ubuntu/RESULTADOS.md`  
**Naturaleza del documento:** informe técnico de resultados. No se modificó código para elaborarlo.

---

## 1. Resumen ejecutivo

La campaña validó la preparación de servidores y el motor de aplicaciones de ServerHub en dos distribuciones:

- **Ubuntu 26.04.1 LTS**: preparación, aplicaciones, Compose/rollback y Git/ZIP.
- **Fedora Server 45**: instalación desde cero, preparación idempotente, aplicaciones y Compose/rollback con SELinux en `Enforcing`.

Resultado global: **PASS en todos los flujos ejecutables en laboratorio**.

Se encontraron **10 fallos de producto**, todos corregidos y verificados. Además se documentó **1 comportamiento de robustez mejorable** (baja automática del agente ante desfase de reloj) y varias incidencias de laboratorio que no eran defectos del producto.

Quedan **2 pendientes externos, no aprobados**:

1. **G4**: repositorio privado real de GitHub con deploy key de solo lectura.
2. **Dominio y TLS**: no se probaron por falta de un dominio; se posponen.

El agente final publicado es **1.1.12**, con **189 pruebas** (184 pasan, 0 fallan, 5 omitidas).

---

## 2. Entorno y alcance

| Elemento | Valor |
|---|---|
| Backend | `http://localhost:3000` en el host; `http://10.0.2.2:3000` desde las VM |
| VM Ubuntu | Ubuntu 26.04.1 LTS, SSH `127.0.0.1:2222`, usuario `edgard` |
| VM Fedora | Fedora Server 45 instalada por kickstart, SSH `127.0.0.1:2223`, usuario `edgard` |
| Servidor Ubuntu | `id 32`, usuario de panel `id 14` |
| Servidor Fedora | `id 33`, agente `id 27` |
| Agente final | `1.1.12` |
| Base de datos de pruebas | PostgreSQL local, base `serverhub` |
| Virtualización | VirtualBox sobre Windows 11 |

### Alcance probado

- Preparación completa del servidor en 8 pasos: `inspect`, `packages`, `docker`, `docker-service`, `edge-network`, `caddy`, `firewall`, `deploy-user`.
- Aplicaciones desde imagen pública: crear, desplegar, logs, historial, stop/start/restart, variables, volúmenes y eliminación.
- Docker Compose: V1/V2, logs, ciclo de vida, rollback, healthcheck y validación de Compose inválido.
- Git/ZIP: repositorio público con y sin `Dockerfile`, URL inválida, ZIP con Dockerfile, plantilla Node, ZIP inválido y ZIP corrupto.
- Fedora con SELinux `Enforcing`: etiquetas de contenedor y volumen, firewall `firewalld` y Docker con soporte SELinux.

### Fuera de alcance o pendiente

- Dominio real y TLS.
- Repositorio privado de GitHub con deploy key.
- Certificación adicional de Ubuntu 24.04.
- Repetición completa de Ubuntu con el agente 1.1.12 (ver recomendaciones).

---

## 3. Metodología

- Los casos se ejecutaron contra la **API real** que usa el panel, mediante un harness propio en Node.
- Las comprobaciones del servidor se hicieron por **SSH con sudo**, no solo por la respuesta de la API.
- Cada caso registró fecha, distro, resultado esperado, resultado observado y estado.
- Los fallos se corrigieron en backend o agente, se añadieron pruebas de regresión y se repitieron los casos afectados.
- La evidencia cruda quedó en `test-evidence/2026-12-11-fedora-ubuntu/logs/`.

### Desviaciones de laboratorio

1. **Memoria de Fedora**: se usaron 2 GB porque el host tenía ~2 GB libres; el plan pedía 4 GB.
2. **Sin dominio**: la validación de dominio/TLS quedó pendiente y se
   pospone; esto no invalida los flujos probados de preparación, aplicaciones
   ni Compose.
3. **Sin repo privado**: G4 quedó pendiente y no aprobado.
4. **Edición de fuente por `psql`**: el panel no permite editar la fuente de una app creada. Para publicar “V2” y probar healthcheck se actualizó la columna `applications.source`/`healthcheck` en la base de laboratorio. El resto del flujo usó la API.
5. **Harness en lugar de clics**: se usó la API, no la interfaz visual.
6. **Re-registro del agente**: tras reinicios y desfases de reloj se eliminó la fila del agente muerto, se emitió una clave nueva y se reinstaló el agente.
7. **Snapshot**: no se documentó un snapshot formal de las VM; se trabajó con las VM de laboratorio y se recuperaron manualmente tras apagones.

---

## 4. Fallos de producto encontrados y solución

### 4.1 Tabla resumen

| # | Fallo | Causa | Corrección | Versión | Estado |
|---|---|---|---|---|---|
| 8 | `apt-get update` fallaba con `seteuid 42 failed - Operation not permitted` | `NoNewPrivileges=yes` impedía que apt bajara privilegios a `_apt` en Ubuntu 26.04 | Los comandos apt usan `-o APT::Sandbox::User=root` | Agente 1.1.6 | **Corregido y verificado** |
| 10 | La API de apps devolvía 401 aunque la sesión fuera válida | El router se montó sin `mergeParams`; `req.params.id` era `undefined` | `express.Router({ mergeParams: true })` | Backend | **Corregido; `GET /api/server/32/apps` pasó de 401 a 200** |
| 11 | Crear app devolvía 500 `client.query is not a function` después de insertar | `createAuditLog` se llamaba con 4 argumentos, pero la firma real era `(eventType, details, client)` | Llamadas corregidas a `createAuditLog(evento, { userId, serverId, applicationId })` | Backend | **Corregido y verificado** |
| 12 | Start/stop/restart dejaba la app en `STOPPING` para siempre | Faltaba `const status =` en la rama START/STOP/RESTART | Declaración añadida antes del `UPDATE` | Backend | **Corregido; Ubuntu y Fedora OK** |
| 13 | Deploy Compose fallaba con `commandType is not defined` | `deployCompose` referenciaba una variable heredada del flujo de rollback | `deployCompose` usa solo `payload.source` | Agente 1.1.7 | **Corregido y verificado** |
| 15 | `docker build` abortaba a los 20 minutos | El helper Docker fijaba 20 min para cualquier comando, incluido build | Build con límite de 60 min, ajustable con `SERVERHUB_DOCKER_BUILD_TIMEOUT_MS` | Agente 1.1.8 | **Corregido; G1 construyó y arrancó** |
| 16 | `dnf upgrade`/paquetes abortaban a los 20 minutos | Timeout fijo en gestores de paquetes | Límite de 60 min en apt y dnf, ajustable con `SERVERHUB_PACKAGE_TIMEOUT_MS` | Agente 1.1.9 | **Corregido; preparación Fedora OK** |
| 19 | dnf5 rechazaba `config-manager --add-repo` | Fedora 45 usa dnf5 con sintaxis distinta | `addrepo --from-repofile=<url>` + `dnf5-plugins`; dnf4 mantiene `--add-repo`; detección por `release` | Agente 1.1.10 / 1.1.11 | **Corregido y verificado en Fedora** |
| 20 | Scriptlets RPM fallaban con `exit status 127` | `NoNewPrivileges=yes` + SELinux `Enforcing` impedía la transición a `rpm_script_t` | Se retira `NoNewPrivileges=yes` de la unidad systemd | Agente 1.1.10 | **Corregido; Fedora prepara sin errores** |
| 21 | Docker arrancaba sin SELinux aunque el host estuviera en `Enforcing` | Docker CE no activa SELinux por defecto en Fedora | Fusión de `"selinux-enabled": true` en `/etc/docker/daemon.json`, reinicio condicional y verificación de `SecurityOptions` | Agente 1.1.12 | **Corregido; contenedor `container_t` y volumen `container_file_t`** |

### 4.2 Detalle de los fallos principales

#### Hallazgo 8 — Sandbox de apt con `NoNewPrivileges`

En Ubuntu 26.04, la unidad systemd del agente usaba `NoNewPrivileges=yes`. Eso impedía que `apt-get` bajara privilegios al usuario `_apt` y el paso `packages` fallaba con `E: seteuid 42 failed - Operation not permitted`.

**Solución:** los comandos apt pasan `-o APT::Sandbox::User=root`. Se mantuvo el endurecimiento del servicio y se añadieron pruebas de regresión.

**Verificación:** preparación FULL de Ubuntu `COMPLETED`, con `apt-get update` y paquetes sin errores.

#### Hallazgo 10 — Router de aplicaciones sin `mergeParams`

El backend montaba `applicationRoutes` en `/api/server/:id/apps`, pero el router se creó con `express.Router()` sin `mergeParams`. Dentro del router, `req.params.id` era `undefined`; `requireAdminSession` no encontraba la sesión y la API devolvía 401.

**Solución:** `express.Router({ mergeParams: true })`.

**Verificación:** `GET /api/server/32/apps` pasó de 401 a 200. Afectaba a toda la API de aplicaciones, incluida la del panel.

#### Hallazgo 11 — Firma incorrecta de `createAuditLog`

Crear una aplicación devolvía 500 `client.query is not a function` después de insertarla. La causa era una llamada con cuatro argumentos cuando la firma real era `createAuditLog(eventType, details, client = pool)`; el tercer argumento (una cadena) se usaba como cliente de base de datos.

**Solución:** se corrigieron las tres llamadas de crear/actualizar env/volúmenes para pasar `createAuditLog(evento, { userId, serverId, applicationId })`.

**Verificación:** crear aplicaciones, guardar variables y volúmenes dejó de devolver 500.

#### Hallazgo 12 — Estado de start/stop/restart no persistido

Al parar una app, el contenedor se paraba y el comando terminaba bien, pero la aplicación quedaba en `STOPPING` para siempre. Faltaba la declaración `const status =` en la rama START/STOP/RESTART; el `UPDATE applications SET status = $2` recibía `undefined` y violaba el `NOT NULL`.

**Solución:** se añadió la declaración.

**Verificación:** stop, start y restart quedaron en `STOPPED`/`RUNNING` correctamente en Ubuntu y Fedora.

#### Hallazgo 13 — `deployCompose` usaba `commandType` sin recibirlo

El despliegue de una app Compose fallaba en el agente con `commandType is not defined`. `deployCompose(payload, reportEvent)` referenciaba una variable del flujo de rollback que no era parámetro.

**Solución:** el despliegue normal usa solo `payload.source`. El rollback real sigue ejecutándose en `runContainerCommand`.

**Verificación:** Compose V1 y V2 desplegaron correctamente.

#### Hallazgo 15 — Timeout fijo de 20 minutos para `docker build`

El primer despliegue Git de un repositorio público real (`docker/welcome-to-docker`, React) falló a los ~19 minutos de `npm ci` con `Tiempo de espera agotado ejecutando docker`. El helper Docker fijaba 20 min para cualquier comando.

**Solución:** `docker build` usa 60 min, ajustable con `SERVERHUB_DOCKER_BUILD_TIMEOUT_MS`; el mensaje de timeout indica cuánto se esperó.

**Verificación:** el mismo repositorio construyó y arrancó con el agente 1.1.8.

#### Hallazgo 16 — Timeout fijo de 20 minutos para gestores de paquetes

La primera preparación de Fedora falló en `packages` porque `dnf upgrade` bajaba 561 MB (155 paquetes) a ~110 KiB/s y superaba los 20 min.

**Solución:** todos los comandos de paquetes (índices, upgrade e instalación de Docker, en apt y dnf) usan 60 min, ajustable con `SERVERHUB_PACKAGE_TIMEOUT_MS`.

**Verificación:** preparación de Fedora `COMPLETED` con el agente 1.1.9.

#### Hallazgo 19 — dnf5 rompe `config-manager --add-repo`

Fedora 45 trae dnf5 5.4.10. La preparación falló en `docker` con `Unknown argument "--add-repo" for command "config-manager"`. La sintaxis correcta es `dnf config-manager addrepo --from-repofile=<url>`, y el subcomando lo aporta `dnf5-plugins`. dnf4 mantiene `--add-repo` con `dnf-plugins-core`.

**Solución:** `crearPlanDocker` elige sintaxis y paquete de plugins según la versión (`usaDnf5`). La primera prueba real con 1.1.10 seguía usando dnf4 porque `systeminformation` devolvía `codename="Forty Five"`; el agente 1.1.11 recibe también `release` y detecta dnf5 por la versión numérica.

**Verificación:** Docker CE se instaló desde el repo oficial en Fedora 45 con dnf5.

#### Hallazgo 20 — `NoNewPrivileges` + SELinux rompe los scriptlets RPM

Dentro del servicio del agente, los scriptlets de paquetes fallaban con `scriptlet failed, exit status 127` (en `dnf-plugins-core`, `unbound-libs`, `man-db`, `systemd`), aunque `dnf` interactivo funcionaba. Se aisló con `systemd-run`: con `NoNewPrivileges=yes` fallaba el `%prein`; con `NoNewPrivileges=no` terminaba en `Complete!`.

**Solución:** se retira `NoNewPrivileges=yes` de la unidad systemd y se documenta el motivo; el resto del endurecimiento se conserva.

**Verificación:** la unidad instalada quedó con `NoNewPrivileges=no` y la preparación de Fedora completó los paquetes.

#### Hallazgo 21 — Docker CE arranca sin SELinux

En Fedora 45, con `container-selinux` instalado y SELinux `Enforcing`, `dockerd` arrancaba sin soporte SELinux:

- `docker info --format '{{json .SecurityOptions}}'` solo mostraba `seccomp`/`cgroupns`.
- Los contenedores quedaban `unconfined_t`.
- El volumen nombrado no recibía etiqueta `container_file_t`.
- `/etc/docker/daemon.json` no existía.

**Solución (agente 1.1.12):** el paso `docker-service`, si el host está en `Enforcing`:

1. Lee `/etc/docker/daemon.json` si existe.
2. Fusiona `{"selinux-enabled": true}` conservando las claves existentes.
3. Rechaza JSON inválido sin modificar nada.
4. Escribe con modo `0644`.
5. Reinicia Docker solo si la clave cambia.
6. Verifica que `SecurityOptions` reporte SELinux.

**Verificación en Fedora:**

- `daemon.json` con `"selinux-enabled": true`.
- `docker info` con `name=selinux`.
- Contenedor con `ProcessLabel=system_u:system_r:container_t:s0:c137,c507`.
- Volumen con `system_u:object_r:container_file_t:s0` en el host.
- Lectura/escritura correcta dentro del volumen.
- `docker exec ... cat /proc/self/attr/current` devuelve `container_t`.
- Sin AVC recientes.

---

## 5. Comportamiento mejorable no bloqueante

### Hallazgo 14 — Desfase de reloj y baja automática del agente

Tras suspenderse el host y reanudarse la VM, el reloj del invitado quedó ~21 h atrás. Las peticiones firmadas se rechazaron con `Petición expirada`; el agente interpretó que su token ya no era válido, borró sus credenciales y se dio de baja.

Es un comportamiento defendible frente a replay, pero conviene que el agente distinga “token revocado” de “reloj desfasado” y no se autodestruya por un salto de hora.

**Estado:** documentado como mejora, no bloqueante. Se recuperó sincronizando el reloj (`date -u -s`, `hwclock --systohc`) y re-registrando el agente.

---

## 6. Incidencias de laboratorio y del harness

Estas incidencias no fueron fallos del producto, pero afectaron a la ejecución y se registran para reproducir la campaña:

| Incidencia | Tratamiento |
|---|---|
| `unattended-upgrades` retenía el lock de apt | Se detuvo y enmascaró solo en la VM de laboratorio |
| Apagado sucio de la VM Fedora | Ciclo `poweroff`/`startvm`; se recuperó sin reinstalar |
| RPM a medio aplicar tras corte de dnf | `dnf upgrade --allowerasing 'systemd*'` y `dnf upgrade` completo |
| Pérdida de credenciales del agente tras reinicio | Re-registro con clave nueva y reinstalación del agente |
| Host suspendido / VM colgada | Apagado en frío y arranque headless |
| `systemctl start docker` lento en la VM | Esperas de 2–3 min; no era fallo |
| Rollback Compose lento | Hasta ~5 min en la VM lenta; no era fallo |
| `firewall` encolado tras apagón | La VM se apagó entre `caddy` y `firewall`; no fue fallo del agente |
| `sudoCommand` expandía `$()` antes de `sudo` | Corregido con comillas simples POSIX (`shellQuote`) |
| A7c usaba `ls -Z` dentro de BusyBox | Reescrito con `cat /proc/self/attr/current` y `ls -Zd` en el host |
| `cleanup-apps.js` interpretaba mal `--label` | Corregido el parseo de argumentos |
| C8b dejaba una fuente Compose inválida publicada por `psql` | Se restaura la fuente al terminar para permitir la limpieza por API |
| `fetch` podía quedarse esperando por keep-alive muerto | `AbortSignal.timeout(90 s)` y reintento en GET |

---

## 7. Resultados por fase

### 7.1 Ubuntu — Preparación

**Estado: PASS.**

| Comprobación | Esperado | Observado |
|---|---|---|
| Preparación FULL (1.ª) | `COMPLETED` con 8 pasos | `COMPLETED` (id 14, agente 1.1.6) |
| Preparación FULL (2.ª) | `COMPLETED`, idempotente | `COMPLETED` (id 15), mismos pasos |
| Repetición tras reinicio del host | `COMPLETED` | `COMPLETED` (id 18, agente 1.1.7) |
| Repetición idempotente | `COMPLETED` | `COMPLETED` (id 19), mismos pasos |
| Docker | instalado y operativo | Docker 29.10.2 |
| Compose | plugin V2 | Docker Compose v5.8.1 |
| Red edge | `serverhub-edge` | creada |
| Caddy | `serverhub-caddy` arriba | `Up`, sirviendo |
| Firewall | 22/80/443 | `ufw` activo con 22, 80, 443 (v4 y v6) |
| deploy-user | usuario creado | `COMPLETED` |
| Docker funcional | `hello-world` exit 0 | exit 0 |

Antes del PASS se corrigieron los hallazgos 7 y 8 (lock de apt y sandbox `_apt`). Tras el reinicio del host se repitió la preparación; las pasadas 18 y 19 dieron PASS e idempotencia.

### 7.2 Ubuntu — Aplicaciones

**Estado: PASS (15/15).**

| Caso | Esperado | Observado |
|---|---|---|
| A1 | crear app IMAGE, desplegar y contenedor real | `201`, `APP_DEPLOY` COMPLETED, `RUNNING`, contenedor presente |
| A2 | logs e historial | `APP_LOGS` COMPLETED, `deployments=1` |
| A3 | stop desde el panel | `STOPPED` y contenedor ausente |
| A4 | start | `RUNNING` |
| A5 | restart | `RUNNING` |
| A6 | variables de entorno | `LAB_FLAG=valor-de-prueba` dentro del contenedor |
| A7 | volumen nombrado y persistencia | `persistente` tras redespliegue |
| A8 | quitar variable y volumen | sin `LAB_FLAG`, sin `/data` |
| A9 | eliminar aplicación | `202`, contenedor eliminado |

Evidencia: `logs/apps-ubuntu.log` y `logs/apps-ubuntu.json`.

### 7.3 Ubuntu — Compose y rollback

**Estado: PASS (14/14).**

| Caso | Esperado | Observado |
|---|---|---|
| C1 | Compose V1 desplegado y contenedor arriba | `COMPLETED`, `nginx:alpine` |
| C2 | logs de Compose | `COMPLETED`, 1603 bytes |
| C3 | stop / start / restart | `STOPPED` y luego `RUNNING` |
| C4 | publicar V2 y desplegar | `COMPLETED`, `httpd:alpine` |
| C5 | rollback V2 → V1 | `COMPLETED`, vuelve `nginx:alpine` |
| C6 | rollback sin versión previa | `FAILED` con mensaje explícito |
| C7 | healthcheck fallido no tumba la versión sana | deploy `FAILED`, contenedor anterior sigue arriba |
| C8 | Compose inválido | rechazo `400` al crear y `FAILED` en el agente |

Nota: “V2” y `healthcheck` se publicaron actualizando la columna en PostgreSQL; el resto del flujo usó la API.

Evidencia: `logs/compose-ubuntu.log` y `logs/compose-ubuntu.json`.

### 7.4 Ubuntu — Git y ZIP

**Estado: PASS (12/13; G4 pendiente, no aprobado).**

| Caso | Esperado | Observado |
|---|---|---|
| G1a | crear app GIT pública con Dockerfile | `201` |
| G1b | clonar, construir y arrancar | deploy `COMPLETED`, `RUNNING` |
| G2a | crear app GIT pública sin Dockerfile | `201` (`heroku/node-js-getting-started`) |
| G2b | plantilla Node generada y contenedor arriba | deploy `COMPLETED`, `RUNNING` |
| G3 | URL Git no válida | `400` con mensaje explícito |
| G4 | repo privado con deploy key | **PENDIENTE** (sin repo privado real) |
| Z1a/b/c | ZIP con Dockerfile: crear, subir, desplegar | `201`, upload `200`, `COMPLETED`, `RUNNING` |
| Z2a/b | ZIP Node: subir y desplegar | upload `200`, `COMPLETED`, `RUNNING` |
| Z3 | ZIP sin Dockerfile ni package.json | deploy `FAILED` con mensaje claro |
| Z4 | ZIP corrupto | deploy `FAILED`, sin éxito falso |

El primer intento de G1 falló por el timeout de build (hallazgo 15). Con el agente 1.1.8 el mismo repo construyó y arrancó. G1 se validó sobre la app 11 ya desplegada para no repetir 30 min de compilación en la VM lenta.

Evidencia: `logs/git-zip-ubuntu.log` y `logs/git-zip-ubuntu.json`.

### 7.5 Fedora — Instalación y agente

La instalación desatendida con kickstart (`fedora/fedora.ks`) tuvo un primer intento fallido con LVM: se colgaba creando el disklabel. Se cambió a `autopart --type=plain` y el kickstart se entregó en una ISO auxiliar con etiqueta **OEMDRV**.

| Paso | Esperado | Observado |
|---|---|---|
| Arranque del DVD | menú Fedora 45 | prueba de medios + Anaconda 45.38 |
| Kickstart | sin preguntas, `Enforcing`, sshd | aplicado (usuario `edgard`, firewall ssh) |
| Particionado | `plain`, sin LVM | `biosboot` + `/` en `/dev/sda` |
| Reinicio y SSH | login en `127.0.0.1:2223` | `Fedora release 45 (Forty Five)` |
| SELinux | `Enforcing` | `Enforcing` |
| Firewall | `firewalld` activo con ssh | activo |
| Agente | instalado y online | 1.1.8 al instalar (agente 26); al cierre, agente 27 en 1.1.12 |

El host se suspendió a mitad de la instalación y se perdió el primer intento; se repitió desde cero. En el reinicio, con el DVD montado, el BIOS volvió a arrancar el instalador; hay que expulsar el medio o poner el disco primero.

### 7.6 Fedora — Preparación

**Estado: PASS (preparaciones 30–33: ids 30/31 con agente 1.1.11 e ids 32/33 con agente 1.1.12).**

| Comprobación | Esperado | Observado |
|---|---|---|
| Preparación FULL (1.ª, 1.1.11) | `COMPLETED` con 8 pasos | `COMPLETED` (id 30) |
| Preparación FULL (2.ª, 1.1.11) | idempotente | `COMPLETED` (id 31), `mismos pasos=true` |
| Preparación FULL (1.ª, 1.1.12) | `COMPLETED` con 8 pasos | `COMPLETED` (id 32) |
| Preparación FULL (2.ª, 1.1.12) | idempotente | `COMPLETED` (id 33), `mismos pasos=true` |
| Docker | instalado y operativo | Docker 29.10.2 (dnf5 `addrepo`) |
| Compose | plugin V2 | Docker Compose v5.8.1 |
| Red edge | `serverhub-edge` | creada |
| Caddy | `serverhub-caddy` arriba | `Up` |
| Firewall | `firewalld` con SSH/80/443 | activo (`ssh`, `http`, `https`) |
| deploy-user | usuario creado | `COMPLETED` |
| SELinux del host | `Enforcing` | `Enforcing` |
| SELinux en Docker | `SecurityOptions` con SELinux y etiquetas reales | `daemon.json` con `"selinux-enabled": true`, `name=selinux`, `container_t`, `container_file_t` |
| Docker funcional | `hello-world` exit 0 | exit 0 |

Nota: antes del PASS, la VM se apagó entre los pasos `caddy` y `firewall` (el comando 697 quedó encolado y expiró al reiniciar el backend días después); no fue fallo del agente. Se revirtió un `http` añadido durante el diagnóstico manual y se repitió la preparación completa. Tras el hallazgo 21 se actualizó a 1.1.12 y se repitieron las dos pasadas FULL.

### 7.7 Fedora — Aplicaciones

**Estado: PASS (16/16) con agente 1.1.12, SELinux `Enforcing` y Docker con SELinux activo.**

| Caso | Esperado | Observado |
|---|---|---|
| A1a–A1d | crear IMAGE, desplegar, `RUNNING`, contenedor real | `201`, `APP_DEPLOY` COMPLETED, `RUNNING`, `serverhub-labimg298977` |
| A2a/b | logs e historial | `APP_LOGS` COMPLETED, `deployments=1` |
| A3–A5 | stop / start / restart | `STOPPED` (contenedor ausente), luego `RUNNING` |
| A6a/b | variables de entorno | `LAB_FLAG=valor-de-prueba` dentro del contenedor |
| A7a/b | volumen nombrado y persistencia | `labdata-labimg298977`, `keep.txt` = `persistente` tras redespliegue |
| A7c | SELinux `Enforcing`, Docker con SELinux y volumen etiquetado/accesible | `getenforce=Enforcing`; `SecurityOptions` con `name=selinux`; contenedor `system_u:system_r:container_t:s0:c181,c370`; host `system_u:object_r:container_file_t:s0 /var/lib/docker/volumes/labdata-labimg298977/_data`; lectura `persistente` |
| A8 | quitar variable y volumen | `RUNNING` sin `LAB_FLAG` ni `/data` |
| A9 | eliminar aplicación | `202`, contenedor eliminado |

Una primera pasada con agente 1.1.11 dio 15/16; A7c falló solo por el harness (usaba `ls -Z` dentro de BusyBox y `$(docker volume ...)` se expandía en el shell SSH exterior antes de `sudo`). Se corrigió el harness y se repitió la fase completa con 1.1.12 y Docker con SELinux.

Evidencia: `logs/apps-fedora.log` y `logs/apps-fedora.json`.

### 7.8 Fedora — Compose y rollback

**Estado: PASS (14/14) con agente 1.1.12, SELinux `Enforcing` y Docker con SELinux activo.**

| Caso | Esperado | Observado |
|---|---|---|
| C1 | Compose V1 desplegado y contenedor arriba | `COMPLETED`, `nginx:alpine` |
| C2 | logs de Compose | `COMPLETED`, 1692 bytes |
| C3 | stop / start / restart | `STOPPED` y luego `RUNNING` |
| C4 | publicar V2 y desplegar | `COMPLETED`, `httpd:alpine` |
| C5 | rollback V2 → V1 | `COMPLETED`, vuelve `nginx:alpine` |
| C6 | rollback sin versión previa | `FAILED` con mensaje explícito |
| C7 | healthcheck fallido no tumba la versión sana | deploy `FAILED`, contenedor anterior sigue arriba |
| C8 | Compose inválido | rechazo `400` al crear y `FAILED` en el agente |

Nota: “V2” y `healthcheck` se publicaron por `psql`. En C8b la fuente inválida también se publicó por `psql`; al terminar se restaura para que la limpieza pueda eliminar la app por la API. El rollback Compose puede tardar varios minutos en la VM lenta.

Evidencia: `logs/compose-fedora.log` y `logs/compose-fedora.json`.

---

## 8. SELinux en Fedora: comportamiento final

La validación se hizo sin desactivar SELinux:

- Host en `Enforcing`.
- `container-selinux` instalado.
- Docker con `"selinux-enabled": true`.
- `SecurityOptions`: `["name=seccomp,profile=builtin","name=selinux","name=cgroupns"]`.
- Contenedor de prueba: `ProcessLabel=system_u:system_r:container_t:s0:c137,c507`.
- Volumen de prueba: `MountLabel=system_u:object_r:container_file_t:s0:c137,c507`.
- Volumen en host: `system_u:object_r:container_file_t:s0 /var/lib/docker/volumes/.../_data`.
- `docker exec ... cat /proc/self/attr/current` devuelve `container_t`.
- Lectura y escritura en el volumen correctas.
- Sin AVC recientes.

Esto confirma que el aislamiento SELinux no solo está activo en el host, sino que Docker lo aplica a los contenedores y a los volúmenes nombrados.

---

## 9. Comparativa Ubuntu vs Fedora

| Aspecto / caso | Ubuntu 26.04 | Fedora Server 45 | Diferencia / nota |
|---|---|---|---|
| Preparación FULL idempotente | **PASS** (ids 14, 15, 18, 19) | **PASS** (ids 30–33; 32/33 con 1.1.12) | Mismos 8 pasos y estado final |
| Gestor de paquetes | `apt` con `APT::Sandbox::User=root` | `dnf5` (`config-manager addrepo`, `dnf5-plugins`) | Fedora 45 usa dnf5; dnf4 mantiene `--add-repo` |
| Firewall | `ufw` con 22/80/443 | `firewalld` con `ssh`/`http`/`https` | Adaptador por distro |
| SELinux del host | No aplica | `Enforcing` | Fedora no lo desactiva |
| SELinux en Docker | No aplica | `daemon.json` con `"selinux-enabled": true`; `container_t` / `container_file_t` | Corregido en agente 1.1.12 (hallazgo 21) |
| Aplicaciones | **PASS (15/15)** | **PASS (16/16)** | Fedora añade A7c de etiquetas SELinux |
| Compose y rollback | **PASS (14/14)** | **PASS (14/14)** | Mismos resultados y contenedores |
| Git y ZIP | **PASS (12/13)**; G4 pendiente | No repetido | Validado en Ubuntu con el mismo agente; G4 pendiente |
| Dominio/TLS | **PENDIENTE** | **PENDIENTE** | Sin dominio en esta campaña |

---

## 10. Estado final verificado

### Fedora

- Agente `27` en **1.1.12**, online.
- SELinux del host: **`Enforcing`**.
- Docker: **29.10.2** con `name=selinux`.
- `/etc/docker/daemon.json`: `"selinux-enabled": true`.
- Compose: **v5.8.1**.
- `firewalld` activo con `ssh`, `http`, `https`.
- `serverhub-caddy` arriba.
- Sin aplicaciones de prueba en la API.
- Volúmenes de laboratorio eliminados.
- Evidencia: `logs/fedora-final-state.log`.

### Ubuntu

- Preparación, aplicaciones, Compose y Git/ZIP validados durante la campaña.
- No se repitió una pasada final con el agente 1.1.12; ver recomendaciones.

---

## 11. Pendientes y recomendaciones

### Pendientes externos

1. **G4 — repo privado GitHub + deploy key:** no aprobado. No hubo acceso a un repositorio privado real ni `gh` en la campaña.
2. **Fase 4 — dominio y TLS:** no aprobado. No hay dominio disponible.

### Recomendaciones

1. **Pasada de humo en Ubuntu con 1.1.12:** preparación + apps + Compose, para certificar la versión final del agente también en Ubuntu. Las correcciones posteriores a Ubuntu fueron específicas de Fedora, pero conviene confirmar que el paquete final no rompe Ubuntu.
2. **Mejorar el manejo de reloj del agente:** distinguir token revocado de reloj desfasado para evitar autobajas.
3. **Retomar G4 y dominio/TLS** cuando estén disponibles un repositorio
   privado y un dominio de pruebas. Son validaciones aplazadas y no bloquean
   la preparación ni los flujos probados de aplicaciones y Compose.
4. **Verificar la trazabilidad en Git** al retomar la campaña y mantener la
   evidencia asociada a los cambios publicados.
5. **Documentar la desviación de 2 GB** de Fedora si se repite la campaña con 4 GB.

---

## 12. Evidencia disponible

- `test-evidence/2026-12-11-fedora-ubuntu/RESULTADOS.md` — resultados consolidados.
- `test-evidence/2026-12-11-fedora-ubuntu/logs/` — salida cruda de preparación, apps, Compose, Git/ZIP y estado final.
- `test-evidence/2026-12-11-fedora-ubuntu/logs/apps-fedora.log` / `.json` — apps Fedora con SELinux.
- `test-evidence/2026-12-11-fedora-ubuntu/logs/compose-fedora.log` / `.json` — Compose Fedora.
- `test-evidence/2026-12-11-fedora-ubuntu/logs/fedora-final-state.log` — estado final de Fedora.
- `test-evidence/2026-12-11-fedora-ubuntu/state-ubuntu.json` — servidor, agente y clave de Ubuntu.
- `test-evidence/2026-12-11-fedora-ubuntu/state-fedora.json` — servidor, agente y clave de Fedora.
- `test-evidence/2026-12-11-fedora-ubuntu/harness/` — harness de API y SSH usado en la campaña.

---

## 13. Conclusión

El sistema funciona de extremo a extremo en los escenarios probados:

- La preparación es repetible e idempotente en Ubuntu y Fedora.
- Las aplicaciones se crean, despliegan, operan, actualizan y eliminan correctamente.
- Compose despliega, hace rollback y protege la versión sana ante healthchecks fallidos.
- Git/ZIP funciona en los casos públicos y locales probados.
- Fedora mantiene SELinux `Enforcing` y Docker confina contenedores y etiqueta volúmenes.

No quedan fallos abiertos que impidan operar en los escenarios probados. La
preparación, las aplicaciones y Compose/rollback pasaron en Ubuntu y Fedora;
G4 (repo privado) y dominio/TLS quedan explícitamente aplazados y no bloquean
esta validación. Ubuntu 24.04 no se certificó y la pasada de humo de Ubuntu con
el agente 1.1.12 sigue recomendada.
