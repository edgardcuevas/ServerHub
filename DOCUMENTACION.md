# DOCUMENTACION TECNICA - ServerHub

## 1. Descripcion general

ServerHub es una aplicacion web para registrar, monitorear y administrar servidores mediante un agente Node.js instalado en cada servidor.

El sistema esta compuesto por un frontend React/Vite, una API REST Express, PostgreSQL y el agente ServerHub. El frontend y el agente se comunican con el backend por HTTP. No se implementan WebSocket, SSE ni Socket.IO.

## 2. Funcionalidades actuales

- Registro, login, refresh rotatorio, logout y consulta del perfil de usuarios.
- CRUD de servidores y verificacion de la contrasena administrativa.
- Generacion y listado de claves temporales para registrar agentes.
- Registro de agentes, heartbeat, informacion del sistema, metricas y renovacion de tokens.
- Dashboard agregado, estado de agentes y alertas activas o historicas.
- Sesiones administrativas de 15 minutos, renovables hasta un maximo absoluto de 2 horas.
- Inicio, detencion y reinicio de servicios remotos.
- Exploracion, descarga, subida, creacion de carpetas, renombrado, eliminacion y movimiento de archivos.
- Ejecucion de comandos mediante una cola consultada por el agente.
- Preparacion automatizada de servidores Linux (inspect, packages, Docker oficial, servicio, red edge, Caddy, firewall, usuario deploy) con preflight, idempotencia, reintento por paso y log en vivo.
- Primera entrega de PostgreSQL gestionado para agentes Linux 1.2.0+: contenedor aislado sin puerto publicado, persistencia en volumen, acceso privado desde aplicaciones no-Compose del mismo VPS, backups manuales y restauracion. No admite aún conexiones entre servidores ni desde clientes externos.

## 3. Arquitectura y flujo

```mermaid
flowchart TD
    A[Navegador] --> B[Frontend React/Vite]
    B --> C[API REST Express]
    C --> D[(PostgreSQL)]
    C <--> E[Agente Node.js]
    E --> F[Servicios y archivos del servidor]
```

1. El usuario se registra o inicia sesion.
2. Crea un servidor y genera una clave de registro que vence en 24 horas.
3. El agente se inicia con esa clave y se registra en `POST /api/agent/register`.
4. El backend devuelve un token y un secreto para firmar las peticiones posteriores.
5. El agente envia heartbeat y metricas cada 10 segundos.
6. El frontend consulta el dashboard cada 20 segundos y el detalle de servidor cada 15 segundos.

El backend comprueba la conexion a PostgreSQL antes de iniciar. Ejecuta una tarea de deteccion de agentes offline cada 5 minutos, una evaluacion de umbrales de CPU, RAM y disco cada 5 minutos, una limpieza de sesiones administrativas caducadas cada 15 minutos y una limpieza diaria de metricas con mas de 90 dias, programada a las 03:00.

## 4. Tecnologias

| Componente | Tecnologia | Uso |
|---|---|---|
| Backend | Node.js CommonJS, Express 5 | API REST |
| Frontend | React 19, React Router 7, Vite 8 | Interfaz web |
| Base de datos | PostgreSQL, `pg` | Persistencia |
| Agente | Node.js, Axios, systeminformation | Comunicacion y datos del servidor |
| Autenticacion | JSON Web Token, bcrypt | Usuarios y contrasenas |
| Validacion | Joi | Payloads del agente |
| Tareas | node-cron | Jobs del backend |
| Desarrollo frontend | ESLint | Linting |

Las versiones concretas se encuentran en los `package.json` de cada componente.

## 5. Estructura del proyecto

```text
ServerHub/
├── backend/
│   └── src/
│       ├── config/          # PostgreSQL, entorno y configuracion SSH
│       ├── controllers/     # Controladores HTTP
│       ├── jobs/            # Offline y limpieza de metricas
│       ├── middlewares/     # JWT, agente, sesiones y validacion
│       ├── routes/          # Rutas de la API
│       ├── services/        # Logica de negocio y acceso a datos
│       ├── utils/           # Logger, nonces y utilidades
│       └── validators/      # Esquemas Joi
├── frontend/
│   └── src/
│       ├── components/      # Componentes React
│       ├── pages/           # Login, registro, dashboard y servidores
│       ├── services/        # Cliente y servicios de API
│       └── config/          # URL de API
├── serverhub-agent/
│   └── src/
│       ├── config/          # Configuracion del agente
│       ├── services/        # Registro, metricas, comandos y sistema
│       └── utils/           # Firma, nonce, logs y lock
├── ARCHITECTURE.md
├── README.md
└── docker-compose.yml
```

Entradas: `backend/src/server.js`, `frontend/src/main.jsx` y `serverhub-agent/src/index.js`.

## 6. Instalacion y ejecucion

No existe un `package.json` en la raiz. Instala dependencias desde cada componente.

### Backend

```bash
cd backend
npm install
npm run dev
```

`npm start` ejecuta el backend con Node.js sin `nodemon`. El puerto predeterminado es `3000`. El proceso termina si no puede conectarse a PostgreSQL.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Scripts disponibles: `dev`, `build`, `preview`, `lint` y `test`.

### Agente

```bash
cd serverhub-agent
npm install
node src/index.js SHUB-XXXX-XXXX
```

La clave se genera desde `POST /api/registration-keys` y se utiliza una sola vez. El agente requiere Node.js 18 o superior y soporta Windows y sistemas Unix. Sus pruebas se ejecutan con `npm test`; la validacion contra el backend real, con `npm run test:e2e`.

En Linux puede instalarse con un solo comando. El panel lo muestra al crear el servidor y en la pestaña **Instalación** de la ficha administrativa:

```bash
curl -fsSL http://servidor:3000/api/agent/install.sh \
  | sudo bash -s -- \
      --api-url http://servidor:3000 \
      --registration-key SHUB-XXXX-XXXX
```

Descarga la última versión publicada, comprueba su SHA-256, instala Node.js 18+ si falta y deja el servicio activo. La dirección puede ser una IP o un dominio: se toma del Host con el que se entra al panel, salvo que `PUBLIC_BASE_URL` fije otra.

Si el panel puede cambiar de dirección, añade una o varias URLs de respaldo. El agente las probará en orden cuando la principal no responda:

```bash
curl -fsSL http://servidor:3000/api/agent/install.sh \
  | sudo bash -s -- \
      --api-url http://servidor:3000 \
      --api-fallback-url https://panel.ejemplo.com
```

También se puede usar el instalador clásico desde el repositorio:

```bash
sudo bash ./scripts/install.sh \
  --api-url http://servidor:3000 \
  --registration-key SHUB-XXXX-XXXX
```

El instalador copia el agente a `/opt/serverhub-agent`, escribe las credenciales en `/var/lib/serverhub/credentials.json` y habilita `serverhub-agent.service`. Si falta Node.js 18 o superior, lo instala automáticamente con el repositorio oficial o, como respaldo, con el paquete de la distribución; `--no-node-install` desactiva esa instalación. Por defecto el servicio corre como `root`, porque administra servicios y archivos de todo el sistema; `--user` permite cambiarlo, con la advertencia de que esas operaciones pueden fallar. `--api-url` ajusta `apiUrl` en la configuración instalada; sin esa opción, edítalo antes de registrar. Sin clave de registro deja el servicio instalado y muestra los pasos para registrar el agente.

#### Versiones de Linux soportadas

El instalador systemd y el agente requieren Linux con `systemd`, `bash` y Node.js 18 o superior. El soporte declarado es:

- Ubuntu 20.04 LTS o superior.
- Debian 11 o superior.
- RHEL 9, CentOS Stream 9, Rocky Linux 9 y AlmaLinux 9 o superior.
- Fedora 38 o superior.

Otras distribuciones con `systemd` pueden funcionar, pero no se consideran soportadas ni se validan en CI. En Windows el agente se ejecuta como proceso normal sobre Windows 10/11 o Windows Server 2016 o superior; no usa systemd y no incluye instalador de servicio.

`docker-compose.yml` esta vacio; no configura PostgreSQL, backend ni frontend.

## 7. Configuracion

### Backend: `.env`

Copia `backend/.env.example` a `backend/.env` y cambia los valores de ejemplo. El backend no arranca si falta `JWT_SECRET`, si faltan `ADMIN_SESSION_TOKEN_PEPPER` o `REFRESH_TOKEN_PEPPER`, si estos no son cadenas de al menos 64 caracteres hexadecimales o si coinciden entre si o con `JWT_SECRET`.

| Variable | Uso | Valor por defecto |
|---|---|---|
| `PORT` | Puerto HTTP | `3000` |
| `NODE_ENV` | `development` o `production`; afecta a HSTS y a `Secure` | Sin valor |
| `LOG_LEVEL` | Nivel minimo de los logs: `error`, `warn`, `info` o `debug` | `info` |
| `FRONTEND_URL` | Origen permitido por CORS con credenciales | `http://localhost:5173` |
| `TRUST_PROXY` | Proxy de confianza: `false`, `true` o cantidad de saltos | `false` |
| `DB_HOST` | Host PostgreSQL | Sin valor en codigo |
| `DB_PORT` | Puerto PostgreSQL | Sin valor en codigo |
| `DB_NAME` | Base de datos | Sin valor en codigo |
| `DB_USER` | Usuario PostgreSQL | Sin valor en codigo |
| `DB_PASSWORD` | Contrasena PostgreSQL | Sin valor en codigo |
| `DATABASE_URL_TEST` | Opcional, solo pruebas de integracion: base exclusiva cuyo nombre contenga `test` | Sin valor |
| `DB_POOL_MAX` | Clientes maximos del pool | `10` |
| `DB_POOL_IDLE_TIMEOUT_MS` | Tiempo maximo de un cliente inactivo | `10000` |
| `DB_POOL_CONNECTION_TIMEOUT_MS` | Espera maxima para obtener conexion | `5000` |
| `STREAM_REGISTRY_TTL_MS` | Vida maxima de una transferencia abandonada | `3600000` |
| `STREAM_REGISTRY_SWEEP_MS` | Frecuencia del barrido de transferencias caducadas | `60000` |
| `DASHBOARD_WINDOW_HOURS` | Ventana del promedio del dashboard | `1` |
| `SMTP_HOST` | Host SMTP del canal de email. Si falta, el canal no esta disponible | Sin valor |
| `SMTP_PORT` | Puerto SMTP | `587` |
| `SMTP_SECURE` | `true` para TLS directo (normalmente puerto 465) | `false` |
| `SMTP_USER` | Usuario SMTP | Sin valor |
| `SMTP_PASS` | Contrasena SMTP | Sin valor |
| `MAIL_FROM` | Remitente de los correos | `ServerHub <no-reply@serverhub.local>` |
| `TELEGRAM_API_BASE` | Base de la API de Telegram; solo se cambia en pruebas | `https://api.telegram.org` |
| `NOTIFICATION_BATCH_SIZE` | Notificaciones por pasada del job (cada 30 s) | `25` |
| `NOTIFICATION_MAX_ATTEMPTS` | Intentos antes de marcar un aviso como fallido | `3` |
| `WEBHOOK_TIMEOUT_MS` | Espera maxima de un webhook o de Telegram | `5000` |
| `JWT_SECRET` | Firma de JWT | Sin valor en codigo |
| `ADMIN_SESSION_TOKEN_PEPPER` | Pepper HMAC de los tokens de sesion administrativa (64 hex, obligatorio, distinto de `JWT_SECRET`) | Sin valor en codigo |
| `REFRESH_TOKEN_PEPPER` | Pepper HMAC de los refresh tokens (64 hex, obligatorio, distinto de `JWT_SECRET` y del anterior) | Sin valor en codigo |
| `COOKIE_SAMESITE` | `SameSite` de las cookies de sesion: `lax`, `strict` o `none` | `lax` |
| `COOKIE_SECURE` | Marca `Secure` en las cookies. `none` la fuerza | `true` en produccion |
| `AGENT_AUTH_MODE` | `legacy` acepta la firma antigua del agente; `strict` solo la nueva | `legacy` |
| `AGENT_RELEASES_DIR` | Directorio con los paquetes publicados y el manifiesto | `backend/releases` |
| `AGENT_INSTALLER_PATH` | Instalador de un solo comando que sirve `/api/agent/install.sh` | `<AGENT_RELEASES_DIR>/install.sh` |
| `PUBLIC_BASE_URL` | URL publica del panel para armar el comando de instalacion. Si falta, se usa el Host de la peticion | Sin valor |

`TRUST_PROXY=true` confia en todos los proxies; usalo solo si el backend no es accesible directamente desde clientes. En topologias con varios saltos, configura el numero exacto de proxies confiables.

El codigo carga estas variables con `dotenv`.

### Registro del backend

`backend/src/utils/logger.js` escribe un evento JSON por linea. Cada entrada tiene `timestamp`, `level`, `message` y, si se proporciona, `context`. Los niveles `info` y `debug` van a stdout; `warn` y `error` van a stderr para que el recolector de errores los separe. `LOG_LEVEL` filtra los niveles inferiores y un valor desconocido cae en `info`, de modo que un error de tecleo no silencia el arranque.

### Frontend: `.env.local`

| Variable | Uso | Valor por defecto |
|---|---|---|
| `VITE_API_URL` | URL base del backend | `http://localhost:3000` |

### Agente: `src/config/config.json`

| Campo | Uso | Valor actual |
|---|---|---|
| `apiUrl` | URL del backend | `http://localhost:3000` |
| `apiFallbackUrls` | Lista ordenada de URLs alternativas; se prueba la siguiente si la principal no responde (error de red o 502/503/504) | `[]` |
| `agentToken` | Token persistido despues del registro | Vacio inicialmente |
| `agentSecret` | Secreto persistido despues del registro | Vacio inicialmente |
| `heartbeatIntervalMs` | Intervalo de heartbeat | `10000` |
| `statsIntervalMs` | Intervalo de metricas | `10000` |
| `version` | Version reportada | `1.0.0` |

El agente usa `fetch` nativo para todas sus peticiones y carga `systeminformation` la primera vez que necesita métricas, no al arrancar. La unidad systemd arranca Node con `--max-old-space-size=192`: es un proceso pequeño y de larga vida, y el límite evita que una fuga ocasional se coma la RAM del servidor.

`apiFallbackUrls` se puede rellenar al instalar con `--api-fallback-url` (repetible) o editando `config.json`. El agente recuerda la última URL que respondió y prueba las demás cuando falla la conexión o un proxy devuelve 502/503/504; los errores 4xx no se reintentan.

### Agente: variables de entorno y credenciales

| Variable | Uso | Valor por defecto |
|---|---|---|
| `SERVERHUB_CREDENTIALS_PATH` | Ruta explicita del JSON de credenciales | Sin valor |
| `SERVERHUB_FILE_ROOTS` | Raices permitidas para las operaciones de archivos, separadas por el separador de rutas del sistema (`:` en Linux, `;` en Windows) | Todo el sistema: `/` en Linux y todas las unidades existentes en Windows |

Sin esa variable, el agente resuelve la ruta en este orden:

1. Linux: `/etc/serverhub/credentials.json` si el usuario puede escribir en `/etc/serverhub`.
2. Linux: `~/.serverhub/credentials.json` en caso contrario.
3. Windows: `%ProgramData%\ServerHub\credentials.json`.

El fichero se escribe con modo `0600` y, si ya existia con permisos mas abiertos, se corrige con `chmod`. La unidad systemd fija `SERVERHUB_CREDENTIALS_PATH=/var/lib/serverhub/credentials.json`. El servicio corre como `root` por defecto porque ServerHub esta disenado para administrar infraestructura existente y futura: servicios, despliegues, Docker, bases de datos, archivos y sistema operativo. Esa administracion exige capacidades completas; el foco de seguridad es reducir la superficie de ataque y corregir vulnerabilidades, no recortar funciones. `--user` permite cambiar el usuario, pero entonces fallan las operaciones que dependen de root (arrancar o parar servicios, matar procesos ajenos, reiniciar, actualizar el agente y escribir fuera de las rutas cedidas); debe tratarse como un modo restringido de monitorizacion.

La unidad aplica un endurecimiento compatible con esa administracion total: `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectControlGroups`, `ProtectClock`, `ProtectHostname`, `RestrictAddressFamilies` y `UMask=0022`. No se aplican `ProtectSystem`, `ProtectHome` ni `PrivateTmp`, porque impedirian administrar archivos, servicios y procesos del servidor, ni `NoNewPrivileges`, porque con SELinux en `Enforcing` impide la transicion a `rpm_script_t` y hace fallar los scriptlets de los RPM. Un usuario dedicado o un helper root separado por socket queda como refactorizacion futura, fuera del alcance actual.

En hosts con SELinux en `Enforcing` (por ejemplo Fedora Server 45), el paso `docker-service` de la preparacion fusiona `{"selinux-enabled": true}` en `/etc/docker/daemon.json`, reinicia Docker solo si la clave cambia y comprueba que `docker info` reporte SELinux en `SecurityOptions`; si el JSON existente es invalido, falla sin modificarlo. Docker CE no activa SELinux por defecto en Fedora, por lo que sin esta clave los contenedores quedarian `unconfined_t` y los volumenes nombrados sin etiqueta `container_file_t`.

Las operaciones de archivos (`FILE_BROWSER`, `SEARCH_FILES`, `DOWNLOAD_FILE`, `UPLOAD_FILE`, `CREATE_FOLDER`, `RENAME_FILE`, `DELETE_FILE`, `MOVE_FILE`, `DOWNLOAD_STREAM` y `UPLOAD_STREAM`) rechazan cualquier ruta con `..` o NUL, resuelven los enlaces simbolicos y comprueban que la ruta final quede dentro de `SERVERHUB_FILE_ROOTS`. Sin esa variable se mantiene la administracion total del servidor, que es el comportamiento historico; para limitarla, por ejemplo a `/home:/srv`, basta con definirla en la unidad systemd o en el entorno del proceso.

## 8. Datos y reglas de negocio

El codigo consulta o escribe las tablas `users`, `servers`, `registration_keys`, `agents`, `server_metrics`, `alerts`, `notification_channels`, `notification_outbox`, `maintenance_windows`, `admin_sessions`, `refresh_tokens`, `file_transfers`, `agent_commands`, `applications`, `deployments`, `env_vars`, `app_domains`, `app_volumes` y `audit_logs`.

- Un usuario es propietario de sus servidores.
- Una clave de registro vence en 24 horas y se marca como usada al registrar el agente.
- El token del agente dura 90 dias y puede renovarse preventivamente cuando quedan 15 dias o menos.
- CPU, RAM y disco validos estan entre 0 y 100. Cada servidor tiene `cpu_threshold`, `ram_threshold` y `disk_threshold` (90 por defecto, enteros de 1 a 100). El job de umbrales (cada 5 minutos) crea alerta cuando la ultima metrica supera el umbral del servidor y la resuelve cuando vuelve a ese umbral o menos.
- Un agente se considera offline cuando su ultimo heartbeat supera 2 minutos o no existe.
- No se duplican alertas activas del mismo tipo para un servidor.
- Una ventana de mantenimiento activa (`starts_at <= NOW() <= ends_at`) excluye al servidor de la evaluacion de metricas y de la deteccion de agentes offline. No borra alertas existentes.
- Cada alerta creada o resuelta se encola en `notification_outbox` para todos los canales habilitados del propietario. El job de notificaciones envia cada 30 segundos, reintenta con backoff lineal y marca `failed` al agotar `NOTIFICATION_MAX_ATTEMPTS`.
- Los secretos de los canales se enmascaran en las respuestas. Las URLs de webhook se validan al crear el canal y en cada envio: solo `http`/`https`, `https` en produccion y sin loopback, rangos privados, link-local ni metadatos de nube.
- Las metricas de mas de 90 dias se eliminan en la tarea de limpieza.
- Un refresh token se guarda solo como HMAC-SHA-256, nunca en claro. Cada uso lo rota; presentar uno ya rotado revoca toda su familia (`family_id`).

Las migraciones viven en `backend/migrations/` y se aplican a mano con `psql -f` (o el cliente que corresponda). El backend no las ejecuta al arrancar. Alertas 2.0 requiere `backend/migrations/20261024_alerting.sql`; sin esa migracion fallan las consultas de umbrales, la pantalla de canales y las ventanas de mantenimiento.

## 9. Autenticacion y sesiones administrativas

### Usuarios

`POST /api/auth/register` crea un usuario con contrasena hash mediante bcrypt (coste 12, el mismo que usa el modulo de sesiones administrativas). Exige nombre de 2 a 80 caracteres, correo valido y contrasena de al menos 10 caracteres con mayuscula, minuscula y digito. La politica **no** se aplica al login: una cuenta creada antes de la regla debe seguir entrando. Las rutas protegidas aceptan el token en la cookie `sh_at` o en `Authorization: Bearer <token>`; si vienen los dos, manda la cookie.

Los refresh tokens viven en `backend/src/services/refresh-token.service.js`. Emiten una familia por login, rotan en cada uso y guardan solo el HMAC del token. Si se presenta un token ya rotado, se revoca la familia entera: esa reutilizacion solo puede venir de una copia. Su pepper (`REFRESH_TOKEN_PEPPER`) se valida al arrancar y debe ser distinto de los demas secretos.

El login responde `{ success, user, csrfToken }` y deja la sesion en cookies: `sh_at` (15 minutos), `sh_rt` (30 dias) y `sh_csrf`. `POST /api/auth/refresh` rota `sh_rt` y emite un `sh_at` nuevo; `POST /api/auth/logout` borra el token y las tres cookies. `GET /api/auth/csrf` entrega un token nuevo para cuando la pagina se recarga y se pierde el que estaba en memoria.

### Limites de frecuencia en el login y el registro

Ambas rutas estan limitadas **por direccion IP**, para evitar la fuerza bruta y el
consumo abusivo de CPU: `bcrypt` es caro a proposito, asi que sin un limite cada
peticion sin autenticar puede provocar segundos de CPU en el backend.

| Ruta | Intentos por IP | Ventana |
|---|---|---|
| `POST /api/auth/login` | 10 | 15 minutos |
| `POST /api/auth/register` | 6 | 15 minutos |

Al superarse la API responde `429` e incluye las cabeceras `Retry-After` y `RateLimit`.

```json
{
  "success": false,
  "message": "Demasiados intentos de inicio de sesión. Intenta nuevamente más tarde."
}
```

Cuatro decisiones que conviene conocer:

- **Los intentos correctos tambien cuentan.** Un login correcto revela si la contrasena
  es correcta, asi que dejarlo fuera de la cuota abriria una via de abuso.
- **El limite es por IP y no por correo.** Si la cuota fuera por correo, un atacante
  podria bloquear a una victima sin conocer su contrasena.
- **La IP se resuelve desde `req.ip`.** `TRUST_PROXY` configura los proxies que Express
  considera confiables; por defecto es `false`. Usa `true` solo si el backend no acepta
  conexiones directas, o configura el numero exacto de saltos.
- **Varias personas detras de la misma NAT comparten cuota.** Por eso el margen es amplio.

#### El login no revela que correos existen

`POST /api/auth/login` devuelve siempre `"Credenciales inválidas"` con status `401`, tanto si
el correo no esta registrado como si la contrasena es incorrecta.

Ademas, el tiempo de respuesta tambien es el mismo, y esto no es automatico: `bcrypt`
tarda ~100 ms, asi que devolver el error de inmediato cuando el correo no existe haria que
esa peticion respondiera mucho mas rapido que una real. Esa diferencia se mide desde fuera y
delata que correos estan registrados. Para evitarlo, el backend ejecuta una comparacion
`bcrypt` **siempre**, tambien cuando el usuario no existe, comparando contra un hash
descartable que no es la contrasena de nadie.

`POST /api/auth/register` si avisa de que el correo ya esta en uso. Es deliberado: sin envio
de correos, ocultarlo dejaria al usuario creyendo que su cuenta se creo bien y lo
descubriria al primer inicio de sesion.

### Identificadores de ruta

Cuando una ruta lleva un identificador, se comprueba que sea un entero **antes** de
llegar al controlador, en `middleware/validate-params.middleware.js`.

El motivo es concreto. Sin esa comprobación, `GET /api/server/abc` pasaba el texto
tal cual a una consulta sobre una columna `integer`, y PostgreSQL respondía:

```json
{
  "success": false,
  "message": "invalid input syntax for type integer: \"abc\""
}
```

Ese mensaje se quedaba en la respuesta del servidor: filtraba el motor de base de
datos y el tipo de la columna, y además convertía una petición mal formada en un
error 500. Cualquier usuario autenticado podía provocarlo escribiendo una letra donde
va un número.

Ahora esas rutas responden:

```json
{
  "success": false,
  "message": "Identificador no válido"
}
```

Cuatro decisiones:

- **El mensaje es fijo a propósito.** Si dijera "el id debe ser un número", confirmaría
  que el formato es correcto y que solo falta buscar. Un mensaje genérico no le da esa
  pista a quien prueba entradas al azar.
- **Un id inválido es un 400, no un 404.** Un `abc` no es un servidor que no exista: es
  una petición mal formada. El 404 queda reservado para un id numérico que no
  corresponde a nadie. Además un 400 no ensucia los registros de error del servidor.
- **También se comprueba el rango.** El máximo de un `integer` de PostgreSQL es
  2147483647. Un número mayor se rechaza con el mismo 400, en lugar de devolver un 500
  por "value out of range".
- **Los UUID no se validan.** `:transferId` es un `crypto.randomUUID()`. Tratarlo como
  entero rompería las descargas y subidas de archivos.

El middleware se monta con `router.use()`, que se ejecuta **antes** de que Express
decida qué ruta es, cuando `req.params` todavía está vacío. Por eso extrae el id de la
URL en lugar de leer `req.params.id`.

### Proteccion CSRF

Las peticiones de escritura que traen cookie de sesion (`sh_at` o `sh_rt`) exigen doble envio: la cookie `sh_csrf` y la cabecera `X-CSRF-Token` deben coincidir. La comparacion es en tiempo constante. Una peticion autenticada solo con `Authorization: Bearer` no lo necesita, porque el navegador no la envia sola. Un desajuste responde `403` con `{"success":false,"message":"Solicitud no válida"}`.

Los atributos de las cookies se configuran con `COOKIE_SAMESITE` y `COOKIE_SECURE`. `SameSite=None` exige `Secure`, y el backend lo fuerza para que una configuracion incorrecta no rompa el login en silencio.

### Cabeceras de seguridad

El backend envia cabeceras de seguridad en todas las respuestas (con `helmet`):

| Cabecera | Valor | Para que |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | Que el navegador no interprete la respuesta con otro tipo de contenido |
| `X-Frame-Options` | `SAMEORIGIN` | Que la API no se embeba en un iframe de otro origen |
| `Referrer-Policy` | `no-referrer` | Que no se filtre la URL de la API al navegar |
| `X-Download-Options` | `noopen` | Que Internet Explorer no abra descargas directamente |
| `X-Permitted-Cross-Domain-Policies` | `none` | Que no se pueda abrir desde Flash o Silverlight |
| `Content-Security-Policy` | ver abajo | Red de seguridad adicional |

Hay dos que **solo se activan en produccion**, porque son irreversibles:

- `Strict-Transport-Security` (HSTS). Dice al navegador "usa siempre HTTPS en este dominio",
  y el navegador lo recuerda aunque el servidor deje de enviarlo. Si se activase por error en
  un entorno de pruebas con un dominio real, ese dominio quedaria inservible hasta que
  expire el `max-age`.
- `upgrade-insecure-requests`, dentro de la CSP. En desarrollo local el frontend se abre por
  `http`, y esa directiva intenta subir a `https` los recursos.

Se activan con `NODE_ENV=production`. En cualquier otro valor se omiten, pero **el resto de
cabeceras siguen mandandose**: desactivar estas dos no desactiva las demas.

### Agentes

Las peticiones autenticadas del agente incluyen:

- `X-Agent-Token`.
- `X-Agent-Signature`, un HMAC-SHA256 de `método\nruta\ntimestamp\nnonce`.
- `timestamp`, validado en una ventana de 30 segundos.
- `nonce`, consumido una sola vez. La implementacion por defecto vive en memoria
  (`utils/nonce-store.js`) con TTL de 30 segundos; la interfaz `consume` permite
  sustituirla por un almacen compartido sin tocar la autenticacion.

La firma cubre el método y la ruta, así que una petición válida no se puede
reutilizar en otro endpoint. Los streams de archivos no tienen cuerpo útil: envían
`timestamp` y `nonce` en `X-Agent-Timestamp` y `X-Agent-Nonce`, y el backend aplica
la misma validación. Además, las dos rutas de stream comprueban que el agente
pertenece al servidor de la transferencia antes de mover un byte.

El modo se controla con `AGENT_AUTH_MODE`. En `legacy` se sigue aceptando la firma
antigua (solo cuerpo) para migrar agentes sin downtime; en `strict` solo vale la
nueva. El orden de despliegue es: backend en `legacy`, migrar los agentes y después
activar `strict`.

El backend compara la firma de forma segura y aplica limites de frecuencia por agente.

### Estado en memoria e intercambiabilidad

El backend guarda hoy tres cosas en memoria: los nonces usados, las descargas
activas y las subidas activas. Las tres estan detras de una interfaz para poder
sustituirlas cuando haya varias replicas:

- **Nonces:** `utils/nonce-store.js` expone `consume`, que devuelve `true` solo la
  primera vez. Una implementacion distribuida puede hacer un `SET NX` sin cambiar
  al llamador.
- **Streams:** `services/stream-registry.service.js` concentra la mecanica comun.
  Los dos registries (`transfer-stream` y `upload-stream`) son envoltorios que
  conservan su contrato anterior.
- **Abandono:** una transferencia sin actividad caduca pasado
  `STREAM_REGISTRY_TTL_MS` (1 hora por defecto). Cada `STREAM_REGISTRY_SWEEP_MS`
  se liberan las caducadas y se destruyen las conexiones asociadas. Un stream
  activo aplaza la expiracion con cada bloque recibido.

Los jobs de agentes offline y limpieza de metricas tienen ahora una guarda de
no-solapamiento, igual que el de umbrales y el de sesiones administrativas. La
guarda protege una instancia; con varias replicas cada una ejecutaria su pasada.

### Sesion administrativa

El usuario verifica la contrasena administrativa del servidor y crea una sesion de 15 minutos. Las operaciones remotas envian su token en `X-Admin-Session`. El middleware valida usuario, servidor, token y expiracion; el logout elimina la sesion. `POST /api/server/:id/admin-session/refresh` renueva la caducidad sin rotar el token, hasta el limite absoluto de 2 horas desde su creacion.

El token nunca se guarda en claro: se almacena su HMAC-SHA256 con un pepper propio (`ADMIN_SESSION_TOKEN_PEPPER`). Esa utilidad vive en `backend/src/utils/token.util.js` y es generica, de modo que los refresh tokens reutilizan la misma logica probada con su propio pepper y sus propios mensajes.

## 10. API y endpoints

Todas las rutas tienen el prefijo indicado. Las rutas no marcadas como publicas requieren la autenticacion indicada por su middleware.

### Salud y autenticacion

| Metodo | Ruta | Acceso |
|---|---|---|
| GET | `/api/health` | Publico |
| GET | `/api/server/health` | Publico |
| POST | `/api/auth/register` | Publico |
| POST | `/api/auth/login` | Publico |
| POST | `/api/auth/refresh` | Cookie `sh_rt` + CSRF |
| POST | `/api/auth/logout` | Cookie `sh_rt` + CSRF |
| GET | `/api/auth/csrf` | Publico |
| GET | `/api/auth/profile` | Cookie `sh_at` o JWT |

`/api/health` ejecuta `SELECT 1` y responde 503 si la base no responde; incluye el estado del pool (`total`, `idle`, `waiting`).

### Servidores y dashboard

| Metodo | Ruta | Acceso |
|---|---|---|
| POST | `/api/server` | JWT |
| GET | `/api/server` | JWT |
| GET | `/api/server/:id` | JWT |
| PUT | `/api/server/:id` | JWT |
| DELETE | `/api/server/:id` | JWT |
| GET | `/api/server/:id/metrics` | JWT |
| GET | `/api/server/:id/latest` | JWT |
| GET | `/api/server/:id/agent` | JWT |
| GET | `/api/server/:id/agent/update` | JWT + sesion administrativa |
| POST | `/api/server/:id/agent/update` | JWT + sesion administrativa |
| POST | `/api/server/:id/agent/decommission` | JWT + sesion administrativa |
| POST | `/api/server/:id/verify-password` | JWT |
| GET | `/api/dashboard` | JWT |

`GET /api/server` acepta `page` y `limit` (maximo 100) y devuelve tambien `total`.

`POST /api/server/:id/agent/decommission` encola un comando `DECOMMISSION` para el agente del servidor. El agente lo reporta como `COMPLETED`, borra sus credenciales y termina; no elimina el servidor. Si el agente no existe responde `404`, y sin sesion administrativa responde `401`.

### Claves, agentes y alertas

| Metodo | Ruta | Acceso |
|---|---|---|
| POST | `/api/registration-keys` | JWT |
| GET | `/api/registration-keys` | JWT |
| POST | `/api/agent/register` | Publico con clave |
| POST | `/api/agent/heartbeat` | Agente |
| POST | `/api/agent/stats` | Agente |
| POST | `/api/agent/system-info` | Agente |
| GET | `/api/agent/releases/:file` | Publico (firma Ed25519) |
| GET | `/api/agent/bootstrap` | Publico: ultima version, SHA-256 y URL del paquete |
| GET | `/api/agent/install.sh` | Publico: instalador de un solo comando |

`POST /api/registration-keys` devuelve, junto a la clave, un objeto `install` con `baseUrl` y `command`: el comando completo que la UI muestra y copia. La URL se toma de `PUBLIC_BASE_URL` o, si no esta definida, del `Host` de la peticion; si el `Host` no es valido, `command` llega como `null` y la interfaz ofrece la instalacion manual con la clave.
| POST | `/api/agent/refresh-token` | Agente |
| POST | `/api/agent/token-info` | Agente |
| GET | `/api/alerts` | JWT |
| GET | `/api/alerts/active` | JWT |

Ambas rutas de alertas devuelven 100 elementos por defecto (maximo 200) y un `nextCursor` para pedir la pagina siguiente.

### Canales de notificacion y mantenimiento

| Metodo | Ruta | Acceso |
|---|---|---|
| GET | `/api/notification-channels` | JWT |
| GET | `/api/notification-channels/capabilities` | JWT |
| POST | `/api/notification-channels` | JWT |
| PUT | `/api/notification-channels/:id` | JWT |
| DELETE | `/api/notification-channels/:id` | JWT |
| POST | `/api/notification-channels/:id/test` | JWT |
| GET | `/api/server/:id/maintenance-windows` | JWT |
| POST | `/api/server/:id/maintenance-windows` | JWT |
| DELETE | `/api/server/:id/maintenance-windows/:windowId` | JWT |

Los canales aceptan `type` `email`, `webhook` o `telegram`. En la respuesta, el secreto del webhook aparece como `••••••` y el token de Telegram se sustituye por `botTokenSet: true`. `capabilities.email` indica si `SMTP_HOST` esta configurado. Las ventanas usan `startsAt` y `endsAt` en ISO 8601 y deben cumplir `endsAt > startsAt`.

### Sesiones, servicios y archivos

| Metodo | Ruta | Acceso |
|---|---|---|
| POST | `/api/server/:id/admin-session` | JWT |
| POST | `/api/server/:id/admin-session/logout` | JWT |
| POST | `/api/server/:id/admin-session/refresh` | JWT + sesion administrativa |
| GET | `/api/server/:id/services` | JWT + sesion administrativa |
| POST | `/api/server/:id/services/details` | JWT + sesion administrativa |
| POST | `/api/server/:id/services/start` | JWT + sesion administrativa |
| POST | `/api/server/:id/services/stop` | JWT + sesion administrativa |
| POST | `/api/server/:id/services/restart` | JWT + sesion administrativa |
| GET | `/api/server/:id/processes` | JWT + sesion administrativa |
| GET | `/api/server/:id/processes/tree` | JWT + sesion administrativa |
| POST | `/api/server/:id/processes/details` | JWT + sesion administrativa |
| POST | `/api/server/:id/processes/classify` | JWT + sesion administrativa |
| POST | `/api/server/:id/processes/start` | JWT + sesion administrativa |
| POST | `/api/server/:id/processes/kill` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/browse` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/search` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/download` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/upload` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/create-folder` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/rename` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/delete` | JWT + sesion administrativa |
| POST | `/api/server/:id/files/move` | JWT + sesion administrativa |
| POST | `/api/server/:id/system/reboot` | JWT + sesion administrativa |
| GET | `/api/server/:id/technologies/discovery` | JWT + sesion administrativa |
| GET | `/api/server/:id/preparation` | JWT + sesion administrativa |
| POST | `/api/server/:id/preparation` | JWT + sesion administrativa |
| POST | `/api/server/:id/preparation/steps/:step/retry` | JWT + sesion administrativa |
| GET | `/api/server/:id/commands/:commandId` | JWT + sesion administrativa |
| POST | `/api/transfers/:id/download` | JWT + sesion administrativa |
| GET | `/api/transfers/download/:transferId` | JWT + sesion administrativa de la transferencia |
| POST | `/api/transfers/:id/upload` | JWT + sesion administrativa |
| PUT | `/api/transfers/upload/:transferId` | JWT + sesion administrativa de la transferencia |
| POST | `/api/transfers/stream/:transferId` | Agente firmado (descarga por stream) |
| POST | `/api/transfers/upload-stream/:transferId` | Agente firmado (subida por stream) |

### Cola de comandos del agente

| Metodo | Ruta | Acceso |
|---|---|---|
| POST | `/api/agent/commands/pending` | Agente firmado |
| POST | `/api/agent/commands/pending-batch` | Agente firmado |
| POST | `/api/agent/commands/complete` | Agente firmado |
| GET | `/api/agent/commands/download/:id` | JWT y propiedad del servidor |

Los tipos implementados incluyen `PING`, `LIST_PROCESSES`, `GET_PROCESS_DETAILS`, `GET_PROCESS_TREE`, `CLASSIFY_PROCESS`, `KILL_PROCESS`, `START_PROCESS`, `LIST_SERVICES`, `GET_SERVICE_DETAILS`, `START_SERVICE`, `STOP_SERVICE`, `RESTART_SERVICE`, `FILE_BROWSER`, `SEARCH_FILES`, `DOWNLOAD_FILE`, `UPLOAD_FILE`, `CREATE_FOLDER`, `RENAME_FILE`, `DELETE_FILE`, `MOVE_FILE`, `REBOOT_SERVER`, `GET_TECHNOLOGY_DISCOVERY`, `DOWNLOAD_STREAM`, `UPLOAD_STREAM`, `UPDATE_AGENT`, `PREPARE_SERVER`, `APP_DEPLOY`, `APP_GENERATE_DEPLOY_KEY`, `APP_PREPARE_ZIP_UPLOAD`, `APP_LOGS`, `APP_START`, `APP_STOP`, `APP_RESTART`, `APP_ROLLBACK`, `APP_REMOVE`, `DB_CREATE`, `DB_START`, `DB_STOP`, `DB_RESTART`, `DB_REMOVE`, `DB_BACKUP`, `DB_RESTORE`, `DB_CONNECT_APPLICATION` y `DB_DISCONNECT_APPLICATION`.

La Fase 4 permite crear aplicaciones desde una imagen Docker, repositorios
de GitHub públicos (HTTPS) y privados (SSH), ZIP o texto Docker Compose.
El ZIP admite hasta 100 MiB y debe incluir un `Dockerfile` en la raíz o
`package.json` compatible con la plantilla Node; la extracción rechaza rutas
peligrosas, enlaces simbólicos, archivos duplicados y archivos excesivos.
Los repositorios Git también generan una plantilla Node cuando falta el
Dockerfile y contienen `package.json`. Compose valida una sección `services`
de hasta 64 KiB y usa el primer servicio para el enrutado. Se puede definir
un healthcheck opcional; al
redesplegar, el agente espera a que el contenedor nuevo esté saludable antes
de sustituir el activo. Para privados, genera una deploy key desde el panel,
registra en GitHub la clave pública como solo lectura y después despliega; la
clave privada permanece en el agente y se borra al eliminar la aplicación.
El agente construye la imagen y reporta el progreso por eventos.
El panel permite iniciar, parar, reiniciar y hacer rollback; para Compose el
rollback vuelve a desplegar el último Compose ejecutado correctamente.
Las variables cifradas y los volúmenes se pueden reemplazar completos desde
los editores del panel y se aplican en el siguiente despliegue.
Para habilitar la función, aplica manualmente
`backend/migrations/20261128_phase4_applications.sql` antes de iniciar el
backend.

### Bases de datos gestionadas (primera entrega)

La primera entrega administra PostgreSQL 16 y 17 en agentes Linux con
ServerHub Agent 1.2.0 o superior. Cada instancia usa un contenedor, volumen y
red Docker interna propios; no publica el puerto 5432 en el host. La memoria
se limita a `256m`, `512m`, `1g` o `2g`. Los datos sobreviven al reinicio del
contenedor mediante el volumen administrado.

Las rutas de bases de datos cuelgan de
`/api/server/:id/databases` y requieren JWT y sesion administrativa. Permiten
listar/crear, reintentar o eliminar instancias, iniciar/detener/reiniciar,
crear y descargar backups, restaurar, y conectar/desconectar aplicaciones.
La migracion manual requerida es
`backend/migrations/20261219_phase6_managed_postgresql.sql`.

La contraseña se genera automáticamente y se almacena cifrada en el backend.
La cadena de conexión se muestra una sola vez al crear la instancia y se
mantiene cifrada para inyectarse en el siguiente despliegue de la aplicación.
La cadena usa un nombre Docker privado y solo sirve para aplicaciones
no-Compose conectadas a la red Docker de esa base en el mismo VPS; no es un
endpoint público ni sirve desde otro servidor. Compose aún no está admitido.
Tras conectar una app, hay que redesplegarla para aplicar la variable
`SERVERHUB_DATABASE_URL_<id>`.

Los backups se ejecutan manualmente y quedan en el servidor bajo
`/var/lib/serverhub/databases/backups`; se pueden descargar desde el panel.
Restaurar crea primero un backup de seguridad y usa una base temporal antes
de sustituir la base activa. Todavía no hay programación, retención
automática, MySQL/MariaDB ni validación end-to-end en servidores reales.
Tampoco existe todavía un perfil de servidor dedicado a bases de datos, una
red privada entre VPS ni un asistente para migrar bases existentes. ServerHub
no proveerá VPS, gateways VPN ni relays: la futura conectividad multi-VPS se
configurará sobre infraestructura del cliente (peers directos o VPN propia).
El plan para separar servidores de aplicaciones y datos y facilitar
migraciones graduales está en el
[roadmap de aprovisionamiento](ServerHub%20%E2%80%94%20Roadmap%20de%20aprovisionamiento.md).

## 11. Interfaz frontend

- `/login`: inicio de sesion.
- `/register`: registro.
- `/dashboard`: dashboard protegido.
- `/servers/:id`: detalle protegido.
- `/servers/:id/admin`: panel administrativo protegido por la sesion del usuario y una sesion administrativa del servidor.
- `/`: redireccion a `/dashboard`.
- Cualquier otra ruta muestra `NotFound`.

El listado de servidores se carga al entrar y despues de eliminar. El dashboard usa polling de 20 segundos. El detalle actualiza agente y ultima metrica cada 15 segundos, sin recargar el historial en cada ciclo. La pestaña de preparacion del servidor (`/servers/:id/admin`) consulta el estado cada 2 segundos y los eventos del paso en curso.

La sesion no se guarda en `localStorage`. `frontend/src/services/apiClient.js` centraliza las peticiones: envia `credentials: "include"` para que viajen las cookies httpOnly, añade `X-CSRF-Token` en las peticiones de escritura y, ante un `401`, intenta **una sola vez** `POST /api/auth/refresh`; si tambien falla, redirige a `/login`. Las peticiones simultaneas comparten la misma promesa de refresh para no rotar el token dos veces. El token CSRF vive en memoria y, tras recargar, se recupera de la cookie legible `sh_csrf`.

`ProtectedRoute` y `GuestRoute` ya no leen un token local: consultan `GET /api/auth/profile`. La ruta protegida permite el refresh automatico (un `sh_at` caducado con `sh_rt` valido no expulsa al usuario) y no pinta nada hasta resolver la consulta. La ruta de invitado usa una comprobacion silenciosa para que `/register` siga siendo accesible sin sesion.

## 12. Limitaciones conocidas

- No hay un esquema base completo ni datos iniciales en el repositorio. `backend/migrations/` solo contiene migraciones de cambios concretos y se aplican a mano.
- `docker-compose.yml` esta vacio.
- Las pruebas de integracion del backend requieren una base PostgreSQL dedicada configurada en `DATABASE_URL_TEST`.
- El frontend no expone en sus rutas actuales todas las operaciones de archivos, servicios y comandos disponibles en la API.
- El proxy inverso no se detecta automaticamente: el operador debe ajustar `TRUST_PROXY` a su topologia.
- La primera entrega de bases de datos gestionadas requiere PostgreSQL 16/17, Linux, agente 1.2.0+ y aplicar manualmente la migración indicada. Solo conecta aplicaciones del mismo VPS por red Docker privada; no ofrece acceso de clientes externos ni conectividad entre servidores. Los backups no se programan ni se depuran automáticamente; la ejecución real de creación, conexión, reinicio, backup y restauración en Ubuntu/Fedora sigue pendiente.
