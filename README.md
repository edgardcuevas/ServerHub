# ServerHub

Sistema web para registrar, monitorear y administrar servidores mediante un agente Node.js instalado en cada servidor.

## Características principales

- Autenticación de usuarios con JWT en cookie httpOnly, refresh token rotatorio y CSRF de doble envío; contraseñas protegidas con bcrypt.
- Registro, consulta, actualización y eliminación de servidores.
- Vinculación de agentes mediante claves temporales de 24 horas.
- Heartbeats e información del sistema.
- Métricas de CPU, RAM y disco, con historial y última medición.
- Alertas para recursos por encima del umbral de cada servidor (90% por defecto) y agentes sin heartbeat durante más de 2 minutos.
- Notificaciones por email (SMTP), webhook (JSON genérico, Slack o Discord) y Telegram, con reintentos desde una cola persistente.
- Ventanas de mantenimiento puntuales para silenciar las alertas de un servidor mientras se reinicia o actualiza.
- Dashboard agregado y consulta de alertas.
- Sesiones administrativas temporales para operaciones remotas.
- Gestión remota de servicios y archivos mediante comandos ejecutados por el agente.
- Preparación automatizada de servidores Linux (Docker CE desde su repositorio oficial, Caddy en 80/443, UFW/firewalld, usuario `deploy`) con preflight, idempotencia y reintento por paso.
- Aplicaciones desde imágenes Docker, repositorios GitHub públicos/privados o ZIP local (hasta 100 MiB, con `Dockerfile` en la raíz); deploy keys de solo lectura para repos privados, healthchecks con promoción segura y builds/logs consultables desde el panel.
- Primera entrega de PostgreSQL gestionado en Linux: instancia Docker aislada, red privada para aplicaciones del mismo VPS, volumen persistente, backups manuales y restauración. La conectividad entre VPS y el acceso de clientes externos aún no están disponibles.

## Arquitectura

```
Navegador -> Frontend React/Vite -> API REST Express -> PostgreSQL
                                      ^
                                      |
                              Agente Node.js
```

El frontend consulta la API mediante HTTP. No hay WebSocket ni SSE: el dashboard se actualiza cada 20 segundos y el detalle de un servidor actualiza su estado y última métrica cada 15 segundos. El agente envía heartbeats y métricas cada 10 segundos, y consulta comandos pendientes **cada segundo**, porque las acciones del usuario (navegar por carpetas, gestionar servicios) esperan en ese bucle.

## Tecnologías

| Componente | Tecnología |
|---|---|
| Frontend | React 19, React Router 7, Vite 8 |
| Backend | Node.js CommonJS, Express 5 |
| Base de datos | PostgreSQL mediante `pg` |
| Agente | Node.js, Axios, systeminformation |
| Seguridad | JWT, bcrypt, HMAC-SHA256, Joi, rate limit por IP en login y registro, rate limit por agente |
| Notificaciones | nodemailer (SMTP), webhooks con firma HMAC y Telegram Bot API |
| Tareas programadas | node-cron |

## Requisitos

- Node.js **18 o superior** (declarado en `engines` de los tres `package.json`).
- npm.
- PostgreSQL accesible por el backend.

No existe un `package.json` en la raíz. Las dependencias se instalan por separado en `backend`, `frontend` y `serverhub-agent`. `docker-compose.yml` está vacío y no proporciona una instalación Docker.

## Instalación y ejecución

### Backend

Configura las variables de entorno indicadas en [DOCUMENTACION.md](DOCUMENTACION.md) a partir de `backend/.env.example` y asegúrate de que PostgreSQL esté disponible. El backend comprueba la conexión a PostgreSQL antes de iniciar.

```bash
cd backend
npm install
npm run dev
```

Para ejecutar sin `nodemon`:

```bash
npm start
```

El puerto predeterminado es `3000`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

La URL de la API se configura con `VITE_API_URL`; si no se define, el frontend usa `http://localhost:3000`.

### Agente

```bash
cd serverhub-agent
npm install
node src/index.js SHUB-XXXX-XXXX
```

Sustituye la clave por una generada desde la API o el dashboard. El agente soporta Windows y sistemas Unix. Guarda sus credenciales con permisos `0600`:

- Windows: `%ProgramData%\ServerHub\credentials.json`.
- Linux: `$SERVERHUB_CREDENTIALS_PATH` si está definida; si no, `/etc/serverhub/credentials.json` cuando el usuario puede escribir en `/etc/serverhub`; en caso contrario, `~/.serverhub/credentials.json`.

En Linux, el camino recomendado es un solo comando. Se copia desde el panel al crear el servidor (o desde la pestaña **Instalación** de su ficha administrativa):

```bash
curl -fsSL http://servidor:3000/api/agent/install.sh \
  | sudo bash -s -- \
      --api-url http://servidor:3000 \
      --registration-key SHUB-XXXX-XXXX
```

El comando descarga la última versión publicada, comprueba su SHA-256, instala Node.js 18+ si falta y deja `serverhub-agent.service` activo y vinculado al servidor. La URL puede ser una IP o un dominio: el panel usa la misma dirección con la que se entra a él, salvo que se defina `PUBLIC_BASE_URL`.

Si el panel puede cambiar de dirección, añade `--api-fallback-url https://panel.ejemplo.com` (repetible): el agente probará esas URLs cuando la principal no responda.

Si se prefiere el instalador clásico desde un checkout del repositorio:

```bash
sudo bash serverhub-agent/scripts/install.sh \
  --api-url http://servidor:3000 \
  --registration-key SHUB-XXXX-XXXX
```

El instalador copia el agente a `/opt/serverhub-agent`, guarda las credenciales en `/var/lib/serverhub/credentials.json` y habilita `serverhub-agent.service`. Si falta Node.js 18 o superior, lo instala automáticamente: usa el repositorio oficial de Node.js y, si no está disponible, el paquete de la distribución; `--no-node-install` desactiva esa instalación. Por defecto el servicio corre como `root`, porque administra servicios y archivos de todo el sistema; `--user` permite usar otro usuario, con la advertencia de que esas operaciones pueden fallar. `--api-url` ajusta `apiUrl` en la configuración instalada; sin esa opción, edítalo antes de registrar. Sin `--registration-key` deja el servicio instalado y explica cómo registrar el agente antes de arrancarlo.

### Sistemas operativos soportados

El agente requiere Node.js 18 o superior. En Linux, el instalador usa `systemd` y se declara soporte para:

- Ubuntu 20.04 LTS o superior.
- Debian 11 o superior.
- RHEL 9, CentOS Stream 9, Rocky Linux 9 y AlmaLinux 9 o superior.
- Fedora 38 o superior.

Otras distribuciones con `systemd` pueden funcionar, pero no se validan. En Windows el agente corre como proceso normal sobre Windows 10/11 o Windows Server 2016 o superior; no hay instalador de servicio.

## API principal

| Método | Ruta | Uso |
|---|---|---|
| POST | `/api/auth/register` | Registrar usuario |
| POST | `/api/auth/login` | Iniciar sesión |
| POST | `/api/auth/refresh` | Rotar el refresh token y renovar la sesión |
| POST | `/api/auth/logout` | Cerrar sesión y borrar las cookies |
| GET | `/api/auth/csrf` | Recuperar el token CSRF tras recargar |
| GET | `/api/auth/profile` | Consultar perfil autenticado |
| GET/POST | `/api/server` | Listar o crear servidores |
| GET/PUT/DELETE | `/api/server/:id` | Consultar, actualizar o eliminar un servidor |
| GET | `/api/dashboard` | Obtener estadísticas agregadas |
| POST | `/api/registration-keys` | Crear una clave de agente |
| POST | `/api/agent/register` | Registrar un agente |
| POST | `/api/agent/heartbeat` | Recibir heartbeat del agente |
| POST | `/api/agent/stats` | Recibir métricas |
| GET/POST | `/api/notification-channels` | Listar o crear canales de notificación |
| GET | `/api/notification-channels/capabilities` | Saber qué canales están disponibles |
| PUT/DELETE | `/api/notification-channels/:id` | Editar o eliminar un canal |
| POST | `/api/notification-channels/:id/test` | Enviar una notificación de prueba |
| GET/POST | `/api/server/:id/maintenance-windows` | Listar o crear ventanas de mantenimiento |
| DELETE | `/api/server/:id/maintenance-windows/:windowId` | Eliminar una ventana |
| GET/POST | `/api/server/:id/databases` | Listar o crear instancias PostgreSQL gestionadas |
| POST/DELETE | `/api/server/:id/databases/:databaseId/...` | Operaciones, conexiones con aplicaciones, backups y restauración |

La lista completa está en [DOCUMENTACION.md](DOCUMENTACION.md).

## Integración continua

`.github/workflows/ci.yml` ejecuta en cada push los tests unitarios del backend y del agente,
y el lint, los tests y el build del frontend. Los tests de integración solo se ejecutan si el
repositorio tiene el secreto `DATABASE_URL_TEST`, que debe apuntar a una base exclusiva de
pruebas con el esquema ya aplicado. En CI corren en serie porque comparten la base de datos.

## Limitaciones actuales

- No hay un esquema base completo ni datos iniciales. `backend/migrations/` contiene solo migraciones de cambios concretos y se aplican a mano; las tablas base deben existir en PostgreSQL. La feature de Alertas 2.0 requiere aplicar `backend/migrations/20261024_alerting.sql` (umbrales, canales, cola y ventanas) tanto en la base real como en la de pruebas.
- No hay configuración Docker implementada.
- La primera entrega de PostgreSQL requiere aplicar manualmente `backend/migrations/20261219_phase6_managed_postgresql.sql` y usar un agente Linux versión 1.2.0 o superior. Solo PostgreSQL 16/17 está disponible; las apps deben estar en el mismo VPS y usar Docker. No hay conectividad entre VPS, acceso externo a la base, backups programados ni retención automática; la validación end-to-end en servidores reales sigue pendiente. El objetivo futuro de servidores dedicados y migraciones se describe en el [roadmap](ServerHub%20%E2%80%94%20Roadmap%20de%20aprovisionamiento.md).
- El frontend expone login, registro, dashboard, listado/detalle de servidores y generación de claves; la API contiene además operaciones remotas para servicios, archivos y comandos.
- Backend y agente tienen suites de pruebas (`npm test`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`). El frontend tiene pruebas de las utilidades y del cliente HTTP (`npm test`) y se valida además con `npm run build` y `npm run lint`.

## Licencia

ISC