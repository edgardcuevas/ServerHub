# ServerHub

## Objetivo

Centralizar el registro, monitoreo y administración de servidores mediante una API y un agente instalado en cada servidor.

## Componentes

1. **Frontend**: aplicación React/Vite con rutas para autenticación, dashboard y detalle de servidores.
2. **Backend**: API REST Express que autentica usuarios, coordina agentes y accede a PostgreSQL.
3. **Agente**: proceso Node.js que registra el servidor, envía información y métricas, y ejecuta comandos remotos.
4. **PostgreSQL**: persistencia de usuarios, servidores, agentes, métricas, alertas, sesiones, comandos y auditoría.

```mermaid
flowchart TD
    A[Navegador] --> B[Frontend React/Vite]
    B --> C[API REST Express]
    C --> D[(PostgreSQL)]
    C <--> E[Agente Node.js]
    E --> F[Servicios y sistema de archivos del servidor]
```

No se utiliza WebSocket, SSE ni Socket.IO. El frontend actualiza datos mediante polling HTTP.

## Flujo de registro y monitoreo

1. El usuario crea una cuenta o inicia sesión.
2. El usuario crea un servidor y genera una clave de registro con vencimiento de 24 horas.
3. El agente se inicia con la clave y llama a `POST /api/agent/register`.
4. El backend crea el agente, devuelve un token y un secreto, y marca la clave como usada.
5. El agente firma sus peticiones con HMAC-SHA256 y envía heartbeat, métricas e información del sistema.
6. El backend guarda las métricas, calcula estados y crea o resuelve alertas.

El heartbeat y las métricas se envían cada 10 segundos. El backend marca un agente como offline después de 2 minutos sin heartbeat. Una tarea revisa agentes offline cada 5 minutos y otra elimina métricas de más de 90 días diariamente a las 03:00.

## Seguridad y autorización

- Las rutas de usuario aceptan el JWT de acceso en la cookie `sh_at` o en `Authorization: Bearer <token>`; si vienen los dos, manda la cookie.
- El access token dura 15 minutos. `POST /api/auth/refresh` rota el refresh token de 30 días (solo se guarda su HMAC) y emite un access token nuevo; reutilizar un refresh ya rotado revoca toda la familia.
- Las peticiones que mutan el estado y llevan cookie de sesión exigen el token CSRF de doble envío (`sh_csrf` + `X-CSRF-Token`).
- Las peticiones del agente usan `X-Agent-Token`, `X-Agent-Signature`, `timestamp` y `nonce`.
- La firma es HMAC-SHA256 de `método\nruta\ntimestamp\nnonce`, con comparación segura; el timestamp admite una ventana de 30 segundos.
- Los streams de archivos usan las mismas credenciales, con `timestamp` y `nonce` en cabeceras porque el cuerpo es binario.
- `AGENT_AUTH_MODE=legacy` acepta temporalmente la firma antigua del cuerpo; `strict` exige la nueva.
- Los nonces se consumen una sola vez. El almacén por defecto está en memoria durante 30 segundos y queda detrás de una interfaz sustituible (`consume`).
- El agente aplica límites de frecuencia: heartbeat y métricas cada 5 segundos como mínimo, información del sistema cada 60 segundos y renovación cada hora.
- Las operaciones remotas requieren JWT y una sesión administrativa del servidor. La sesión dura 15 minutos y se envía en `X-Admin-Session`; se renueva hasta un máximo absoluto de 2 horas.

## Datos persistidos

El código consulta o escribe estas tablas:

- `users`: usuarios y contraseñas hash.
- `servers`: servidores, propietario, descripción, estado y contraseña administrativa hash.
- `registration_keys`: claves, servidor asociado, uso y vencimiento.
- `agents`: token, secreto, vencimiento, versión, hostname, sistema operativo, arquitectura y último heartbeat.
- `server_metrics`: métricas de CPU, RAM y disco.
- `alerts`: alertas por servidor, tipo, mensaje, resolución y momento de resolución.
- `notification_channels`: canales de email, webhook o Telegram de cada usuario.
- `notification_outbox`: cola persistente de avisos pendientes, con intentos y último error.
- `maintenance_windows`: ventanas puntuales que silencian las alertas de un servidor.
- `admin_sessions`: sesiones administrativas temporales.
- `refresh_tokens`: familias y refresh tokens hasheados, con rotación y revocación.
- `file_transfers`: transferencias de subida y descarga, estado, progreso y caducidad.
- `agent_commands`: comandos pendientes y sus resultados.
- `applications`, `deployments`, `env_vars`, `app_domains` y `app_volumes`: aplicaciones por servidor, historial, configuración cifrada, dominios y volúmenes.
- `server_preparations`: preparaciones por servidor, modo, estado, paso actual, warnings y reinicio pendiente.
- `server_preparation_steps`: estado, resumen, warnings y error de cada paso.
- `managed_databases`, `managed_database_backups` y `managed_database_app_access`: instancias PostgreSQL, backups locales y conexiones de aplicaciones.
- `audit_logs`: eventos y detalles en JSON.

Las migraciones viven en `backend/migrations/` y se aplican a mano con `psql -f`; el backend no las ejecuta al arrancar.

## Comandos remotos

El backend encola comandos en `agent_commands`; el agente los consulta, ejecuta y completa. Están implementados `PING`, `LIST_PROCESSES`, `GET_PROCESS_DETAILS`, `GET_PROCESS_TREE`, `CLASSIFY_PROCESS`, `KILL_PROCESS`, `START_PROCESS`, `LIST_SERVICES`, `GET_SERVICE_DETAILS`, `START_SERVICE`, `STOP_SERVICE`, `RESTART_SERVICE`, `FILE_BROWSER`, `SEARCH_FILES`, `DOWNLOAD_FILE`, `UPLOAD_FILE`, `CREATE_FOLDER`, `RENAME_FILE`, `DELETE_FILE`, `MOVE_FILE`, `REBOOT_SERVER`, `GET_TECHNOLOGY_DISCOVERY`, `DOWNLOAD_STREAM`, `UPLOAD_STREAM`, `UPDATE_AGENT`, `PREPARE_SERVER`, `APP_DEPLOY`, `APP_GENERATE_DEPLOY_KEY`, `APP_LOGS`, `APP_START`, `APP_STOP`, `APP_RESTART`, `APP_ROLLBACK`, `APP_REMOVE`, `DB_CREATE`, `DB_START`, `DB_STOP`, `DB_RESTART`, `DB_REMOVE`, `DB_BACKUP`, `DB_RESTORE`, `DB_CONNECT_APPLICATION` y `DB_DISCONNECT_APPLICATION`.

Las operaciones de servicio y archivos se exponen bajo `/api/server/:id`. El agente realiza la operación localmente, con soporte para Windows y Unix según el servicio invocado. La gestión PostgreSQL es una excepción: exige Linux y agente 1.2.0+.

## Preparación del servidor

El backend expone `GET/POST /api/server/:id/preparation` y `POST /api/server/:id/preparation/steps/:step/retry`. Una preparación crea una receta de 8 pasos: `inspect`, `packages`, `docker`, `docker-service`, `edge-network`, `caddy`, `firewall` y `deploy-user`. Cada paso se envía al agente como `PREPARE_SERVER {preparationId, step}`; el agente ejecuta la receta local y reporta eventos en vivo, que el frontend consulta cada 2 segundos.

El preflight del agente bloquea la mutación si el sistema no es Linux preparable, no hay root, la RAM es inferior a 1 GB, el disco libre es inferior a 3 GB, o los puertos 80/443 están ocupados por un proceso no confiable. Por debajo de 5 GB libres se avisa sin bloquear. El agente gatea la versión mínima `>= 1.1.0` y responde `BLOCKED` en Windows/macOS sin efectos.

La preparación avanza paso a paso al completar cada comando; si un paso falla o se bloquea, se puede reintentar solo ese paso. Un job de limpieza marca como `FAILED` los pasos `RUNNING` que superan `PREPARATION_STEP_TIMEOUT_MS` (30 minutos por defecto), lo que permite reintentar tras la muerte del agente.

La preparación real se validó en Ubuntu 26.04.1 y Fedora Server 45. En ambas, `FULL` completó los ocho pasos y la segunda ejecución fue idempotente; `docker run --rm hello-world` terminó correctamente. En Fedora, SELinux permaneció en `Enforcing` y Docker aplicó las etiquetas de contenedor y volumen. La campaña también validó aplicaciones y Compose/rollback en ambas distribuciones. Fedora se probó con 2 GB de RAM, por debajo de los 4 GB previstos. Ubuntu 24.04 y la pasada final de extremo a extremo siguen fuera de esta certificación; consulta `docs/informe-pruebas-reales-ubuntu-fedora.md`.

## Aplicaciones Docker

Las rutas `/api/server/:id/apps` requieren JWT y sesión administrativa. La
creación guarda la aplicación y cifra variables de entorno; el despliegue
encola `APP_DEPLOY` y el agente acepta imágenes Docker, repositorios públicos
de `github.com` por HTTPS, repositorios privados de GitHub por SSH o un ZIP
subido desde el navegador (hasta 100 MiB). Git y ZIP requieren un
`Dockerfile` en la raíz. La transferencia ZIP usa streaming a un archivo
temporal privado y lo promueve atómicamente al completarse; la extracción
rechaza traversal, enlaces simbólicos, duplicados y más de 500 MiB o 10000
entradas. Un healthcheck opcional se ejecuta dentro del
contenedor; el agente espera su estado `healthy` antes de promover un nuevo
despliegue y elimina el contenedor temporal si falla. Para repos privados,
`APP_GENERATE_DEPLOY_KEY` crea
una deploy key Ed25519 por aplicación en el servidor; solo se devuelve la
clave pública para registrarla en GitHub con acceso de lectura. La privada se
mantiene en el agente y se elimina al borrar la aplicación. Git se ejecuta
sin shell y limitado al protocolo requerido; el checkout temporal se elimina
al terminar. Las líneas de build y de `docker logs` se consultan mediante el
canal de eventos cada dos segundos.

Docker Compose acepta un fichero válido con sección `services` de hasta
64 KiB y lo despliega mediante `docker compose` con un proyecto aislado.
`APP_ROLLBACK` busca el último Compose completado distinto del activo y lo
ejecuta de nuevo. Las variables y volúmenes se reemplazan mediante rutas
administrativas dedicadas y quedan disponibles en la siguiente ejecución.
Los repositorios y ZIP de Node pueden generar temporalmente un Dockerfile
para Express o Vite cuando no existe uno. El
enrutado de dominios con Caddy y TLS automático ya está disponible. La migración
`20261128_phase4_applications.sql` debe aplicarse manualmente antes de usar
estas rutas.

## PostgreSQL gestionado

La primera entrega permite crear PostgreSQL 16/17 en un contenedor Docker por
instancia, con volumen persistente, límite de memoria y red `--internal` sin
puerto publicado. La migración
`backend/migrations/20261219_phase6_managed_postgresql.sql` crea las tablas de
instancias, backups y asociaciones. Las contraseñas se cifran en el backend y
solo se adjuntan al comando de creación cuando el agente las consulta; las
cadenas de conexión se cifran y se añaden al comando `APP_DEPLOY` en memoria.
Las aplicaciones no-Compose se conectan a la red privada y reciben
`SERVERHUB_DATABASE_URL_<id>` en el siguiente despliegue.

Los backups y la restauración son operaciones manuales; el agente guarda
volcados locales bajo `/var/lib/serverhub/databases/backups`. No hay todavía
retención automática, programación, soporte MySQL/MariaDB ni prueba real
end-to-end. La restauración protege la base actual con un backup antes de
restaurar en una base temporal. La dirección `db-<id>` solo resuelve dentro
de la red Docker de la misma máquina: no es un endpoint remoto ni público.
Las operaciones usan la sesión administrativa existente.

## Objetivo de evolución: servidores por función

El diseño objetivo permite usar un VPS completo (apps y DB) o separar
servidores de aplicaciones y de bases de datos. Esa separación todavía no
está implementada: las asociaciones actuales exigen el mismo agente y la
conexión depende de una red Docker local.

La siguiente evolución debe establecer una identidad y un perfil/capacidades
por servidor, y conectar nodos mediante infraestructura del cliente. ServerHub
puede coordinar y distribuir configuración autenticada, pero no debe alojar
gateways, nodos centrales ni relays, ni transportar tráfico de clientes. Una
opción es configurar peers WireGuard directamente en los VPS del cliente; otra
es integrarse con una VPN/overlay que el cliente opere o contrate. Las claves
privadas permanecen en los nodos y el plano de datos no pasa por ServerHub.
La conexión directa requiere endpoints alcanzables; redes tras NAT o sin
conectividad directa necesitarán configuración de red del cliente o su propia
VPN, sin relay de ServerHub. PostgreSQL no se expone a Internet por defecto.

Después se podrá ofrecer un runtime nativo como alternativa a Docker y un
flujo de migración que inspeccione compatibilidad, pruebe la restauración y
permita un corte controlado. Las migraciones de gran tamaño con interrupción
mínima requerirán replicación continua; no se resuelven con un `pg_dump`
aislado.

## Tareas y sincronización

- Agente: heartbeat cada 10 segundos, métricas cada 10 segundos, polling de comandos cada segundo, renovación preventiva del token cada hora y comprobación diaria de expiración.
- Backend: detección de agentes offline cada 5 minutos, alertas por umbral cada 5 minutos, envío de notificaciones cada 30 segundos, limpieza de métricas a las 03:00, limpieza de sesiones administrativas caducadas y limpieza cada minuto de pasos de preparación vencidos. Los jobs tienen guarda de no-solapamiento.

### Alertas y notificaciones

El job de umbrales evalúa la última métrica de cada agente contra `servers.cpu_threshold`, `ram_threshold` y `disk_threshold`. Los servidores con una ventana de mantenimiento activa se excluyen de la evaluación: no se crean alertas nuevas y las existentes se conservan.

Las alertas creadas o resueltas se encolan en `notification_outbox` para cada canal habilitado del propietario. El job de notificaciones reclama un lote con `FOR UPDATE SKIP LOCKED`, envía por el canal correspondiente y registra el resultado. Los fallos se reintentan con backoff lineal hasta `NOTIFICATION_MAX_ATTEMPTS`; agotado el máximo, la fila queda como `failed` con el último error.

Los secretos de los canales (secreto del webhook y token de Telegram) se guardan para poder firmar o llamar a la API, pero `GET /api/notification-channels` los enmascara. Las URLs de webhook se validan al crear el canal y otra vez en cada envío: solo `http`/`https`, `https` obligatorio en producción y prohibición de loopback, rangos privados, link-local y metadatos de nube. La firma del webhook es HMAC-SHA256 del cuerpo en `X-ServerHub-Signature`.

La entrega es **al menos una vez**: si el proceso cae entre el envío y el marcado de la fila, el aviso se reintenta y puede duplicarse. El receptor debe tolerar duplicados; el `UNIQUE` de la cola evita duplicar el encolado, no el envío.
- Frontend: dashboard cada 20 segundos y estado/última métrica del detalle cada 15 segundos.

## Despliegue del agente

En Linux, `serverhub-agent/scripts/install.sh` instala el agente en `/opt/serverhub-agent` y habilita `serverhub-agent.service`. Requiere una distribución con `systemd`, `bash` y Node.js 18 o superior; el soporte declarado es Ubuntu 20.04+, Debian 11+, RHEL/CentOS Stream/Rocky/AlmaLinux 9+ y Fedora 38+. La unidad fija `SERVERHUB_CREDENTIALS_PATH=/var/lib/serverhub/credentials.json` y reinicia el proceso si falla. Corre como `root` por defecto porque administra servicios y archivos de todo el sistema; no se aplica un sandbox de filesystem que impediría esas operaciones. `--user` permite cambiarlo con una advertencia.

Sin esa variable, la ruta de credenciales es `/etc/serverhub/credentials.json` si el usuario puede escribir en `/etc/serverhub`; si no, `~/.serverhub/credentials.json`. En Windows se usa `%ProgramData%\ServerHub\credentials.json`. El fichero se escribe con modo `0600`.

## Registro

El backend no escribe con `console` directamente: `backend/src/utils/logger.js` emite una linea JSON por evento con `timestamp`, `level`, `message` y `context` opcional. `info` y `debug` salen por stdout; `warn` y `error`, por stderr. `LOG_LEVEL` (por defecto `info`) filtra los niveles inferiores y un valor invalido no silencia el log. El logger se carga antes que `config/env.js`, de modo que los errores de configuracion tambien salen en el mismo formato.

## Estado en memoria

Los nonces, las descargas activas y las subidas activas viven en memoria y están
detrás de interfaces para poder cambiarlas por estado compartido:

- `utils/nonce-store.js`: `consume(nonce)` atómico; por defecto memoria con TTL de 30 s.
- `services/stream-registry.service.js`: mecánica común de los registros de transferencia y subida.
- Los registros caducan tras `STREAM_REGISTRY_TTL_MS` sin actividad (1 hora por defecto) y un barrido cada `STREAM_REGISTRY_SWEEP_MS` (60 s) destruye las conexiones abandonadas.

Con varias réplicas, el nonce y los registros necesitarían una implementación
compartida; los controladores no cambian porque solo usan la interfaz.

El polling de comandos del agente es de **cada segundo**, y no un intervalo mayor. La razón es que el usuario está esperando: la navegación por carpetas, la gestión de servicios y la lista de procesos pasan por este bucle. Con 10 segundos de espera, una navegación tardaba del orden de 5 segundos de media y 11 en el peor caso.

El coste de un poll tan corto se asume en el backend, no en la espera:

- La consulta que recoge los comandos (`getPendingCommands`) es **una sola sentencia**: un `UPDATE ... RETURNING` con `FOR UPDATE SKIP LOCKED` en el sub-SELECT. Antes eran tres (`BEGIN`, `SELECT ... FOR UPDATE`, `UPDATE`, más `COMMIT`), con la conexión del pool retenida durante todo el poll.
- Un índice sobre `agent_commands (agent_id, status, id)` permite que la consulta use un `Index Scan` y se detenga en el `LIMIT` sin ordenar nada. Sin él hace un recorrido secuencial de la tabla en cada petición.
- `SKIP LOCKED` permite que dos peticiones simultáneas del mismo agente no se bloqueen: la segunda salta las filas que la primera ya tomó.

Con 100 agentes, esto son 100 peticiones por segundo, que Express y PostgreSQL absorben sin dificultad.

## Estructura

```text
ServerHub/
├── backend/
│   └── src/         # API, rutas, controladores, servicios, jobs y validadores
├── frontend/
│   └── src/         # páginas, componentes, servicios y estilos React
├── serverhub-agent/
│   └── src/         # registro, métricas, comandos, credenciales y runtime
├── README.md
├── DOCUMENTACION.md
└── ARCHITECTURE.md
```

El punto de entrada del backend es `backend/src/server.js`, el del frontend `frontend/src/main.jsx` y el del agente `serverhub-agent/src/index.js`.