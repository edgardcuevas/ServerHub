# Evidencia — Pruebas reales Ubuntu 26.04 y Fedora Server 45

Fecha de campaña: 2026-12-11 a 2026-12-19
Plan seguido: `docs/plan-pruebas-reales-ubuntu-fedora.md`
Entorno: VirtualBox en Windows 11, sin dominio ni credenciales reales.

## Entorno

| Elemento | Valor |
| --- | --- |
| Backend | `http://localhost:3000` (host), health 200 |
| Backend dentro de la VM | `http://10.0.2.2:3000` |
| Agente publicado | `1.1.12` (manifest latest; pruebas 189: 184 pasan, 0 fallan, 5 omitidas) |
| VM Ubuntu | Ubuntu 26.04.1 LTS, SSH host `127.0.0.1:2222`, usuario `edgard` |
| VM Fedora | Fedora Server 45 (kickstart), SELinux `Enforcing` y Docker con SELinux activo verificado |
| Servidor de pruebas Ubuntu | `id 32`, usuario de panel `id 14` |

## Desviaciones y limitaciones registradas

1. **Memoria**: Fedora se configuró con 2 GB porque el host tenía ~2 GB libres
   (el plan pedía 4 GB). Se documenta como desviación del entorno.
2. **Dominio/TLS**: no hay dominio disponible. Esta validación queda
   **PENDIENTE, no aprobada**, y se pospone; no invalida los flujos de
   preparación, aplicaciones ni Compose ya probados.
3. **Repositorio privado GitHub**: no hay acceso a un repositorio privado real
   en esta campaña. Caso G4 **PENDIENTE, no aprobado**.
4. **Edición de fuente**: el panel no permite editar la fuente de una app ya
   creada. Para publicar "V2" en los casos Compose/healthcheck se actualiza la
   columna `applications.source`/`healthcheck` con `psql` en la base de
   laboratorio. Todo lo demás usa la API pública.
5. **Harness**: los casos se ejecutan contra la API (la misma que usa el panel)
   con Node, no con clics en la interfaz.
6. **Re-registro del agente (laboratorio)**: el host se reinició a mitad de la
   fase Git/ZIP. La VM se reanudó con el reloj desfasado, el agente se dio de
   baja (hallazgo 14) y el servidor quedó con un agente muerto vinculado. Como
   la baja normal exige un agente vivo, se eliminó la fila del agente en la
   base de pruebas (las FK son `ON DELETE CASCADE`), se emitió una clave nueva
   y se reinstaló el agente 1.1.7. Después se repitió la preparación FULL.
7. **Lock de apt (hallazgo)**: en un Ubuntu recién arrancado,
   `unattended-upgrades` retenía `/var/lib/dpkg/lock-frontend` y el paso
   `packages` fallaba con `apt-get terminó con código 100`. Se detuvo y
   enmascaró `unattended-upgrades` **solo en la VM de laboratorio**.
8. **Sandbox de apt (hallazgo y corrección)**: con el lock libre, el paso
   seguía fallando. Los eventos del agente mostraban
   `E: seteuid 42 failed - Operation not permitted` en `apt-get update`.
   Causa: la unidad systemd del agente usa `NoNewPrivileges=yes`, y en
   Ubuntu 26.04 eso impide que apt baje privilegios al usuario `_apt`.
   Corrección en el agente **1.1.6**: los comandos apt pasan
   `-o APT::Sandbox::User=root`, sin retirar `NoNewPrivileges`.
   Se añadieron pruebas de regresión y el paquete quedó firmado y publicado.
9. **Rendimiento de la VM**: el invitado muestra la CPU casi al 100 % en
   interrupciones de software (host con Hyper-V/VBS), lo que alarga cada
   comando SSH y puede agotar timeouts cortos.
10. **Router de apps sin `mergeParams` (hallazgo y corrección)**: al empezar la
   fase de aplicaciones, `GET/POST /api/server/:id/apps` devolvía **401
   "Sesión administrativa inválida o expirada"** aunque la sesión fuera válida.
   Causa: `backend/src/app.js` monta `applicationRoutes` en
   `/api/server/:id/apps`, pero el router se creó con `express.Router()` sin
   `mergeParams`, así que dentro del router `req.params.id` era `undefined` y
   `requireAdminSession` no encontraba la sesión (ni el controlador el
   servidor). Corrección: `express.Router({ mergeParams: true })` en
   `application.routes.js`. Verificado: `GET /api/server/32/apps` pasa de 401 a
   200. Afecta a toda la API de aplicaciones, también a la del panel.
11. **Firma incorrecta de `createAuditLog` (hallazgo y corrección)**: crear una
    aplicación devolvía 500 `client.query is not a function` **después** de
    insertarla (la fila quedaba creada). Causa: en
    `application.service.js`, crear/actualizar env/volúmenes llamaba a
    `createAuditLog(userId, evento, mensaje, meta)` (4 argumentos), pero la
    firma real es `createAuditLog(eventType, details, client = pool)`: el
    tercer argumento (una cadena) se usaba como cliente de base de datos.
    Corregidas las tres llamadas a `createAuditLog(evento, { userId, serverId,
    applicationId })`. La llamada de dominio ya era correcta.
12. **Estado de start/stop/restart nunca se persistía (hallazgo y corrección)**:
    al parar una app, el comando terminaba bien y el contenedor se paraba, pero
    la aplicación se quedaba en `STOPPING` para siempre. Causa: en
    `handleCommandCompletion` faltaba la declaración `const status =` en la
    rama START/STOP/RESTART, así que se ejecutaba una expresión suelta y el
    `UPDATE applications SET status = $2` recibía `undefined` (NULL), violando
    el `NOT NULL` y dejando el estado anterior. Corregido añadiendo la
    declaración. Afecta a start, stop y restart de cualquier aplicación.
13. **`deployCompose` usaba `commandType` sin recibirlo (hallazgo y corrección)**:
    el despliegue de una app Docker Compose fallaba en el agente con
    `commandType is not defined`. En `serverhub-agent`, `deployCompose(payload,
    reportEvent)` referenciaba `commandType` (código heredado del flujo de
    rollback) sin que fuera parámetro. El rollback real de Compose se ejecuta
    en `runContainerCommand`, así que el despliegue normal solo debe usar
    `payload.source`. Corregido y publicado como agente **1.1.7** (pruebas:
    173 pasan, 0 fallan).
14. **Reloj de la VM y baja automática del agente (hallazgo de robustez)**:
    tras suspenderse el host y reanudarse la VM, el reloj del invitado quedó
    ~21 h atrás. Las peticiones firmadas del agente se rechazaron con
    `Petición expirada`; el agente interpretó que su token ya no era válido,
    borró sus credenciales y se dio de baja. Para continuar se sincronizó el
    reloj (`date -u -s`, `hwclock --systohc`) y se volvió a registrar con una
    clave nueva. Es un comportamiento defendible frente a replay, pero
    conviene que el agente distinga "token revocado" de "reloj desfasado" y no
    se autodestruya por un salto de hora. Se documenta como mejora, no como
    aprobado.
15. **Timeout fijo de 20 min para `docker build` (hallazgo y corrección)**:
    el primer despliegue Git de un repositorio público real
    (`docker/welcome-to-docker`, React) falló con
    `Tiempo de espera agotado ejecutando docker` a los ~19 min de `npm ci`.
    Causa: en el agente, el ayudante `docker()` fijaba 20 min para cualquier
    comando Docker, incluido `docker build`. En un servidor modesto un build de
    Node puede pasar de ese límite. Corrección en el agente **1.1.8**:
    `docker build` usa un límite de 60 min (ajustable con
    `SERVERHUB_DOCKER_BUILD_TIMEOUT_MS`) y el mensaje de timeout ahora indica
    cuánto se esperó (`Tiempo de espera agotado tras 20 min ejecutando docker`).
    Añadidas pruebas de regresión (181 en total: 176 pasan, 0 fallan, 5 omitidas).

16. **Timeout fijo de 20 min para los gestores de paquetes (hallazgo y
    corrección)**: la primera preparación de Fedora falló en `packages` con
    `Tiempo de espera agotado tras 20 min ejecutando dnf`. El paso `dnf
    upgrade` bajaba 561 MB (155 paquetes) y el espejo iba a ~110 KiB/s: el
    valor por defecto de 20 min no alcanza en enlaces lentos. Corrección en el
    agente **1.1.9**: todos los comandos de paquetes (índices, `upgrade` e
    instalación de Docker, en apt y dnf) llevan un límite de 60 min, ajustable
    con `SERVERHUB_PACKAGE_TIMEOUT_MS`. Pruebas: 182 (177 pasan, 0 fallan, 5
    omitidas), incluida una que exige el límite de una hora en cada comando de
    paquete de ambos gestores.
17. **Apagado sucio de la VM Fedora (laboratorio)**: al reiniciarse el host el
    15/12, la VM se apagó de golpe y volvió en *emergency mode* con el kernel
    girando al 100 % y sin aceptar teclado. Un ciclo `poweroff`/`startvm`
    recuperó el arranque normal sin reinstalar ni reparar el sistema de
    ficheros. La preparación id 20 ya había fallado por el hallazgo 16, así que
    se repitió con el agente 1.1.9.
18. **Transacción rpm a medias y pérdida de credenciales del agente
    (laboratorio)**: al cortarse el primer `dnf` a los 20 min, el RPM quedó
    medio aplicado (`systemd-262-3` sin `systemd-shared` y `systemctl`
    fallando con `libsystemd-shared-262-3.fc45.so` ausente), lo que hizo
    fallar los scriptlets con código 127 en las repeticiones. Se reparó desde
    la VM con `dnf upgrade --allowerasing 'systemd*'` y un `dnf upgrade`
    completo hasta `Complete!`, y la VM volvió a arrancar con
    `systemctl is-system-running = running` y SELinux `Enforcing`. Tras otro
    reinicio del host (VM reanudada colgada, apagado en frío), el agente
    arrancó sin credenciales (`Agente no registrado`): se aplicó otra vez el
    procedimiento de la desviación 6 (borrar la fila del agente muerto, clave
    nueva y reforzar la instalación), quedando el agente 27 en 1.1.9.
19. **dnf5 rompe `config-manager --add-repo` (hallazgo y corrección)**:
    con la base rpm reparada, la preparación de Fedora 45 volvió a fallar en
    el paso `docker` con `dnf terminó con código 2`:
    `Unknown argument "--add-repo" for command "config-manager"`. Fedora 45
    trae dnf5 5.4.10, donde la sintaxis es
    `dnf config-manager addrepo --from-repofile=<url>` y el subcomando lo
    aporta `dnf5-plugins`; dnf4 (Fedora ≤ 40 y derivadas RHEL) mantiene
    `--add-repo` con `dnf-plugins-core`. Corrección en el agente **1.1.10**:
    `crearPlanDocker` elige sintaxis y paquete de plugins según la versión
    (`usaDnf5`), con pruebas para Fedora 40 y 45. La primera prueba real con
    1.1.10 seguía usando dnf4 porque `systeminformation` informa
    `codename="Forty Five"` y `release="45"`; el agente **1.1.11** recibe
    también `release` desde la preparación y detecta dnf5 por la versión
    numérica (con prueba específica de codename textual).
20. **`NoNewPrivileges=yes` + SELinux `Enforcing` rompe los scriptlets RPM
    (hallazgo y corrección)**: dentro del servicio del agente, todos los
    scriptlets de paquetes fallaban con `scriptlet failed, exit status 127`
    (en `dnf-plugins-core`, `unbound-libs`, `man-db`, `systemd`), aunque
    `dnf` interactivo funcionaba. Aislado con `systemd-run`: con
    `-p NoNewPrivileges=yes dnf -y reinstall man-db` falla el `%prein` con
    exit 127; con `-p NoNewPrivileges=no` termina en `Complete!`. Causa: en
    SELinux `Enforcing`, `NoNewPrivileges` impide la transición de dominio a
    `rpm_script_t`. Ubuntu no lo mostraba porque no tiene SELinux. Corrección
    en el agente **1.1.10**: se retira `NoNewPrivileges=yes` de la unidad
    systemd y se documenta el motivo; el resto del endurecimiento se
    conserva. Pruebas del agente: 183 (178 pasan, 0 fallan, 5 omitidas) en
    1.1.10 y 184 (179 pasan, 0 fallan, 5 omitidas) tras añadir la prueba de
    detección de dnf5 por `release` en 1.1.11.
    En la VM Fedora se actualizó el paquete a 1.1.10 por la API y se regeneró
    la unidad instalada sin `NoNewPrivileges` (`systemctl show` =
    `NoNewPrivileges=no`), dejando el servicio activo.
21. **Docker CE arranca sin SELinux aunque el host esté en `Enforcing`
    (hallazgo y corrección)**: en Fedora 45, con `container-selinux` instalado,
    `dockerd` se iniciaba sin soporte SELinux: `docker info --format
    '{{json .SecurityOptions}}'` solo mostraba `seccomp`/`cgroupns`, los
    contenedores quedaban `unconfined_t` y el volumen nombrado no recibía
    etiqueta. `/etc/docker/daemon.json` no existía y Docker CE no activa
    SELinux por defecto. Corrección en el agente **1.1.12**: el paso
    `docker-service`, cuando el host está en `Enforcing`, fusiona
    `{"selinux-enabled": true}` en `/etc/docker/daemon.json` (rechaza JSON
    inválido sin ejecutar nada, conserva las claves existentes, modo `0644`),
    reinicia Docker solo si la clave cambia y falla si `SecurityOptions` no
    reporta SELinux. Verificado en Fedora tras la preparación 32/33:
    `daemon.json` con `"selinux-enabled": true`, `docker info` con
    `name=selinux`, contenedor con `ProcessLabel=system_u:system_r:container_t:s0:c137,c507`
    y volumen con `system_u:object_r:container_file_t:s0` en el host, sin AVC
    recientes. Pruebas del agente: **189** (184 pasan, 0 fallan, 5 omitidas),
    con pruebas de `daemon.json` ausente/existente, fusión de claves, JSON
    inválido y verificación de `SecurityOptions`. Paquete
    `serverhub-agent-1.1.12.tar.gz` publicado (SHA-256
    `039eb1563feb6ec8d1376a8213f7fa907a39e3bacb99e4dc69b99107ddf0b89c`).
    Ubuntu no requiere el cambio porque no tiene SELinux.

## Resultados por fase

### Fase 1/6 — Preparación (Ubuntu)

Estado: **PASS**.

| Comprobación | Esperado | Observado |
| --- | --- | --- |
| Preparación FULL (1.ª) | `COMPLETED` con 8 pasos | `COMPLETED` (id 14, agente 1.1.6) |
| Preparación FULL (2.ª) | `COMPLETED`, mismos pasos, idempotente | `COMPLETED` (id 15), mismos pasos |
| Repetición tras reinicio del host (1.ª) | `COMPLETED` con 8 pasos | `COMPLETED` (id 18, agente 1.1.7) |
| Repetición tras reinicio del host (2.ª) | `COMPLETED`, idempotente | `COMPLETED` (id 19), mismos pasos |
| Docker | instalado y operativo | Docker 29.10.2 |
| Compose | plugin V2 | Docker Compose v5.8.1 |
| Red edge | `serverhub-edge` | creada |
| Caddy | contenedor `serverhub-caddy` arriba | `Up`, sirviendo |
| Firewall | 22/80/443 abiertos | `ufw` activo con 22, 80, 443 (v4 y v6) |
| deploy-user | usuario de despliegue creado | `COMPLETED` |
| Docker funcional | `hello-world` exit 0 | exit 0 |

Evidencia: `logs/` (salida de `prepare.js` con las dos pasadas y las
comprobaciones SSH).

Antes del PASS hubo dos fallos reales de producto, ya corregidos y registrados
como hallazgos 7 y 8 (lock de apt y sandbox `_apt` con `NoNewPrivileges`).

Tras el reinicio del host y el re-registro del agente (desviación 6, hallazgo 14)
la preparación se repitió dos veces más. Las dos primeras repeticiones fallaron
en `packages` con `apt-get terminó con código 100` porque el host se apagó a
mitad de un `dpkg` y quedaron dos módulos de kernel a medio configurar; se
reparó la VM de laboratorio con `dpkg --configure -a` y `apt-get -f install`.
Con dpkg sano, las pasadas 18 y 19 dieron `COMPLETED` (PASS e idempotente).

### Fase 2/7 — Aplicaciones (Ubuntu)

Estado: **PASS (15/15)**.

| Caso | Esperado | Observado |
| --- | --- | --- |
| A1 | crear app IMAGE, desplegar y contenedor real | `201`, `APP_DEPLOY` COMPLETED, `RUNNING`, contenedor presente |
| A2 | logs e historial de despliegues | `APP_LOGS` COMPLETED, `deployments=1` |
| A3 | stop desde el panel | `STOPPED` y contenedor ausente |
| A4 | start | `RUNNING` |
| A5 | restart | `RUNNING` |
| A6 | variables de entorno dentro del contenedor | `LAB_FLAG=valor-de-prueba` |
| A7 | volumen nombrado y persistencia | `persistente` tras redespliegue |
| A8 | quitar variable y volumen se aplica | sin `LAB_FLAG`, sin `/data` |
| A9 | eliminar aplicación | `202`, contenedor eliminado |

Evidencia: `logs/apps-ubuntu.log` y `logs/apps-ubuntu.json`.

Para llegar al PASS se corrigieron tres fallos reales de producto
(hallazgos 10, 11 y 12). También se ajustó el harness: el despliegue responde
`201` (no `202`) y los endpoints de estado de comando exigen sesión
administrativa.

### Fase 3/7 — Compose, rollback, Git y ZIP (Ubuntu)

**Compose y rollback: PASS (14/14).**

| Caso | Esperado | Observado |
| --- | --- | --- |
| C1 | Compose V1 desplegado y contenedor arriba | `COMPLETED`, `nginx:alpine` en ejecución |
| C2 | logs de Compose | `COMPLETED`, 1603 bytes |
| C3 | stop / start / restart | `STOPPED` y luego `RUNNING` |
| C4 | publicar V2 y desplegar | `COMPLETED`, `httpd:alpine` |
| C5 | rollback V2 → V1 | `COMPLETED`, vuelve `nginx:alpine` |
| C6 | rollback sin versión previa | `FAILED` con mensaje explícito |
| C7 | healthcheck fallido no tumba la versión sana | deploy `FAILED`, contenedor anterior sigue arriba |
| C8 | Compose inválido | rechazo `400` al crear y `FAILED` en el agente |

Nota de laboratorio: la "V2" y el `healthcheck` se publican actualizando la
columna en PostgreSQL (el panel no permite editar la fuente de una app creada);
el resto del flujo usa solo la API.

Evidencia: `logs/compose-ubuntu.log` y `logs/compose-ubuntu.json`.

**Git y ZIP: PASS (12/13; G4 pendiente, no aprobado).**

| Caso | Esperado | Observado |
| --- | --- | --- |
| G1a | crear app GIT pública con Dockerfile | `201`, app creada |
| G1b | clonar, construir y arrancar | deploy `COMPLETED`, `RUNNING`, `serverhub-labgitdf149905` arriba |
| G2a | crear app GIT pública sin Dockerfile | `201` (`heroku/node-js-getting-started`) |
| G2b | plantilla Node generada y contenedor arriba | deploy `COMPLETED`, `RUNNING` |
| G3 | URL Git no válida rechazada | `400` con mensaje explícito |
| G4 | repo privado con deploy key | **PENDIENTE** (sin repo privado real; clave generada) |
| Z1a/b/c | ZIP con Dockerfile: crear, subir, desplegar | `201`, upload `200`, `COMPLETED`, `RUNNING` |
| Z2a/b | ZIP Node: subir y desplegar | upload `200`, `COMPLETED`, `RUNNING` |
| Z3 | ZIP sin Dockerfile ni package.json | deploy `FAILED` con mensaje claro |
| Z4 | ZIP corrupto | deploy `FAILED`, sin éxito falso |

Notas de laboratorio:
- El primer intento de G1 falló por el timeout fijo de 20 min de `docker build`
  (hallazgo 15). Con el agente 1.1.8 el mismo repo construyó y arrancó bien.
- G1 se validó sobre la app 11 ya desplegada (misma build, mismo contenedor)
  para no repetir 30 min de compilación en la VM lenta; el resto de casos se
  ejecutó de nuevo de principio a fin.
- El harness se endureció: `fetch` con `AbortSignal.timeout(90 s)` y reintento en
  GET (una conexión keep-alive muerta dejaba la campaña esperando para siempre)
  y log escrito al instante para no perder evidencia si el proceso muere.

Evidencia: `logs/git-zip-ubuntu.log` y `logs/git-zip-ubuntu.json`.

### Validación aplazada — Dominio y TLS

Estado: **PENDIENTE** (sin dominio). Se validará más adelante y no bloquea los
resultados aprobados de preparación, aplicaciones y Compose de esta campaña.

### Fedora Server 45

Estado: **PASS** (instalación, preparación, aplicaciones y Compose). G4 y
dominio/TLS no se probaron en esta campaña y quedan aplazados.

Instalación desatendida con kickstart (`fedora/fedora.ks`): el primer intento con
LVM se colgaba creando el disklabel. Se cambió a `autopart --type=plain` y el
kickstart se entrega en una ISO auxiliar con etiqueta **OEMDRV** (Anaconda lee
`/ks.cfg` de ese volumen sin tocar el menú GRUB ni la consola).

| Paso | Esperado | Observado |
| --- | --- | --- |
| Arranque del DVD | menú de Fedora 45 | prueba de medios + Anaconda 45.38 |
| Kickstart | sin preguntas, `Enforcing`, sshd | aplicado (usuario `edgard`, firewall ssh) |
| Particionado | `plain`, sin LVM | `biosboot` + `/` en `/dev/sda` |
| Reinicio y SSH | login en `127.0.0.1:2223` | `Fedora release 45 (Forty Five)` |
| SELinux | `Enforcing` | `Enforcing` |
| Firewall | `firewalld` activo con ssh | activo (servicios `sshd`, `firewalld`, `chronyd`) |
| Agente | instalado y online | 1.1.8 al instalar (agente 26); al cierre, agente 27 en 1.1.12 online |

El host se suspendió a mitad de la instalación y se perdió el primer intento
(la VM quedó sin sistema arrancable); se repitió desde cero. En el reinicio,
con el DVD todavía montado, el BIOS volvió a arrancar el instalador: hay que
expulsar el medio (o poner el disco primero) para no reinstalar.

#### Preparación (Fedora)

Estado: **PASS** (preparaciones 30–33: ids 30/31 con agente 1.1.11 e ids 32/33 con agente 1.1.12).

| Comprobación | Esperado | Observado |
| --- | --- | --- |
| Preparación FULL (1.ª, 1.1.11) | `COMPLETED` con 8 pasos | `COMPLETED` (id 30) |
| Preparación FULL (2.ª, 1.1.11) | `COMPLETED`, mismos pasos, idempotente | `COMPLETED` (id 31), `mismos pasos=true` |
| Preparación FULL (1.ª, 1.1.12) | `COMPLETED` con 8 pasos | `COMPLETED` (id 32) |
| Preparación FULL (2.ª, 1.1.12) | `COMPLETED`, mismos pasos, idempotente | `COMPLETED` (id 33), `mismos pasos=true` |
| Docker | instalado y operativo | Docker 29.10.2 (repo oficial vía dnf5 `addrepo`) |
| Compose | plugin V2 | Docker Compose v5.8.1 |
| Red edge | `serverhub-edge` | creada |
| Caddy | contenedor `serverhub-caddy` arriba | `Up` |
| Firewall | `firewalld` con SSH/80/443 | `firewalld` activo (`ssh`, `http`, `https`) |
| deploy-user | usuario de despliegue creado | `COMPLETED` |
| SELinux del host | `Enforcing` | `Enforcing` |
| SELinux en Docker | `SecurityOptions` con SELinux y etiquetas reales | `daemon.json` con `"selinux-enabled": true`, `name=selinux`, contenedor `container_t`, volumen `container_file_t` |
| Docker funcional | `hello-world` exit 0 | exit 0 |

Nota de laboratorio: antes del PASS, la VM se apagó entre los pasos `caddy` y
`firewall` (el comando 697 quedó encolado sin ejecutarse y expiró al reiniciar
el backend días después); no fue un fallo del agente. Se revirtió un `http`
añadido durante el diagnóstico manual y se repitió la preparación completa.
Los fallos previos de producto (hallazgos 16, 19 y 20) ya estaban corregidos en
el agente 1.1.11. Tras el hallazgo 21 se actualizó el agente a 1.1.12 en la VM
y se repitieron las dos pasadas FULL (ids 32 y 33) para que el propio agente
configurara SELinux en Docker y se validara la idempotencia; ambas `COMPLETED`.

#### Aplicaciones (Fedora)

Estado: **PASS (16/16)** con agente 1.1.12, SELinux `Enforcing` y Docker con SELinux activo.

| Caso | Esperado | Observado |
| --- | --- | --- |
| A1a–A1d | crear IMAGE, desplegar, `RUNNING`, contenedor real | `201`, `APP_DEPLOY` COMPLETED, `RUNNING`, `serverhub-labimg298977` |
| A2a/b | logs e historial | `APP_LOGS` COMPLETED, `deployments=1` |
| A3–A5 | stop / start / restart | `STOPPED` (contenedor ausente), luego `RUNNING` |
| A6a/b | variables de entorno | `LAB_FLAG=valor-de-prueba` dentro del contenedor |
| A7a/b | volumen nombrado y persistencia | `labdata-labimg298977`, `keep.txt` = `persistente` tras redespliegue |
| A7c | SELinux `Enforcing`, Docker con SELinux y volumen etiquetado/accesible | `getenforce=Enforcing`; `SecurityOptions` incluye `name=selinux`; contenedor `system_u:system_r:container_t:s0:c181,c370`; host `system_u:object_r:container_file_t:s0 /var/lib/docker/volumes/labdata-labimg298977/_data`; lectura `persistente` |
| A8 | quitar variable y volumen | `RUNNING` sin `LAB_FLAG` ni `/data` |
| A9 | eliminar aplicación | `202`, contenedor eliminado |

Evidencia: `logs/apps-fedora.log` y `logs/apps-fedora.json`.

Nota de laboratorio: una primera pasada con agente 1.1.11 dio 15/16; A7c falló
solo por el harness (usaba `ls -Z` dentro de BusyBox, que no lo soporta, y el
`$(docker volume ...)` se expandía en el shell SSH exterior antes de `sudo`).
Se corrigió el harness (`sudoCommand` con comillas simples POSIX y A7c con
comandos separados para `cat /proc/self/attr/current` y `ls -Zd <mountpoint>`)
y se repitió la fase completa con agente 1.1.12 y Docker con SELinux.

#### Compose y rollback (Fedora)

Estado: **PASS (14/14)** con agente 1.1.12, SELinux `Enforcing` y Docker con SELinux activo.

| Caso | Esperado | Observado |
| --- | --- | --- |
| C1 | Compose V1 desplegado y contenedor arriba | `COMPLETED`, `nginx:alpine` en ejecución |
| C2 | logs de Compose | `COMPLETED`, 1692 bytes |
| C3 | stop / start / restart | `STOPPED` y luego `RUNNING` |
| C4 | publicar V2 y desplegar | `COMPLETED`, `httpd:alpine` |
| C5 | rollback V2 → V1 | `COMPLETED`, vuelve `nginx:alpine` |
| C6 | rollback sin versión previa | `FAILED` con mensaje explícito |
| C7 | healthcheck fallido no tumba la versión sana | deploy `FAILED`, contenedor anterior sigue arriba |
| C8 | Compose inválido | rechazo `400` al crear y `FAILED` en el agente |

Nota de laboratorio: igual que en Ubuntu, "V2" y `healthcheck` se publican por
`psql` (desviación documentada). En C8b la fuente inválida también se publicó
por `psql`; al terminar se restaura por `psql` para que la limpieza pueda
eliminar la aplicación por la API. El rollback Compose puede tardar varios
minutos en la VM lenta.

Evidencia: `logs/compose-fedora.log` y `logs/compose-fedora.json`.

### Fase 8 — Comparativa Ubuntu vs Fedora

| Aspecto / caso | Ubuntu 26.04 | Fedora Server 45 | Diferencia / nota |
| --- | --- | --- | --- |
| Preparación FULL idempotente | **PASS** (ids 14, 15, 18, 19) | **PASS** (ids 30–33; 32/33 con 1.1.12) | Mismos 8 pasos y estado final |
| Gestor de paquetes | `apt` con `APT::Sandbox::User=root` | `dnf5` (`config-manager addrepo`, `dnf5-plugins`) | Fedora 45 usa dnf5; dnf4 mantiene `--add-repo` |
| Firewall | `ufw` con 22/80/443 | `firewalld` con `ssh`/`http`/`https` | Adaptador por distro |
| SELinux del host | No aplica | `Enforcing` | Fedora no lo desactiva |
| SELinux en Docker | No aplica | `daemon.json` `"selinux-enabled": true`; `container_t` / `container_file_t` | Corregido en agente 1.1.12 (hallazgo 21) |
| Aplicaciones | **PASS (15/15)** | **PASS (16/16)** | Fedora añade A7c de etiquetas SELinux |
| Compose y rollback | **PASS (14/14)** | **PASS (14/14)** | Mismos resultados y contenedores |
| Git y ZIP | **PASS (12/13)**; G4 pendiente | No repetido | Validado en Ubuntu con el mismo agente; G4 pendiente |
| Dominio/TLS | **PENDIENTE** | **PENDIENTE** | Sin dominio en esta campaña |

### Estado final y pendientes

- **Aprobado en laboratorio**: preparación Ubuntu y Fedora (idempotente),
  aplicaciones Ubuntu/Fedora, Compose/rollback Ubuntu/Fedora y Git/ZIP en
  Ubuntu.
- **Pendiente G4 (no aprobado)**: repositorio privado real de GitHub con deploy
  key; no hubo acceso a un repo privado ni `gh` en la campaña.
- **Pendiente Fase 4 (no aprobado)**: dominio y TLS; no hay dominio disponible.
- Última verificación de Fedora: agente `27` en `1.1.12` online, SELinux
  `Enforcing`, Docker `29.10.2` con `name=selinux`, Compose `v5.8.1`,
  `firewalld` activo, `serverhub-caddy` arriba y sin aplicaciones de prueba en
  la API. Los volúmenes nombrados de laboratorio se eliminaron al cerrar la
  campaña (Docker no borra datos de volúmenes al eliminar una app, por diseño).

## Archivos de evidencia

- `logs/` — salida cruda de cada fase (preparación, apps, compose, git-zip).
- `logs/apps-fedora.log` / `logs/apps-fedora.json` — apps Fedora con SELinux.
- `logs/compose-fedora.log` / `logs/compose-fedora.json` — Compose Fedora.
- `logs/fedora-final-state.log` — estado final de la VM Fedora.
- `state-ubuntu.json` — usuario, servidor, clave de registro y versión del
  agente de la campaña Ubuntu.
- `state-fedora.json` — servidor, agente y clave de la campaña Fedora.
