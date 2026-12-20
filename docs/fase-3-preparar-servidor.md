# Fase 3 — Preparar servidor

Plan aprobado para la preparación automática de un servidor Linux para que
ServerHub pueda desplegar aplicaciones sobre él: instalar Docker CE desde su
repositorio oficial, levantar Caddy como edge en los puertos 80/443, configurar
el firewall y crear el usuario de despliegue. La fase se divide en 3.1 a 3.5
y requiere validación funcional real antes de cerrarse.

## Objetivo

Dejar un servidor Linux listo para desplegar contenedores con Docker y Caddy
como proxy/edge, con el firewall abierto en SSH (puerto real detectado),
80 y 443, y un usuario `deploy` en el grupo `docker`. La preparación debe ser
idempotente, reintentable por paso y observable en vivo desde el panel.

## 3.1 — Eventos del comando

- Migración `agent_command_events` para almacenar logs por comando.
- Servicio, controlador y rutas del backend para leer eventos.
- Reporter con buffer en el agente y ejecución con streaming.
- Verificación: unitarias e integración del flujo de eventos.

## 3.2 — Agente: preflight y adaptadores Linux

**Archivos nuevos**

- `serverhub-agent/src/services/preparation.service.js`
- `serverhub-agent/src/adapters/package-manager.js`
- `serverhub-agent/src/utils/exec.util.js`

**Pasos de la receta**

| Paso | Acción | Idempotencia |
|---|---|---|
| `inspect` | Distro, versión, RAM, disco, puertos, Docker, Caddy, firewall, SELinux, puerto SSH | Solo lectura |
| `packages` | `apt-get update` + `upgrade` / `dnf upgrade -y` | Sin paquetes nuevos termina rápido |
| `docker` | Repo oficial, clave y paquetes `docker-ce`, `buildx`, `compose` | Si `docker` y `docker compose` funcionan, se omite |
| `docker-service` | `enable` + `start` + `docker info` | Repetible |
| `edge-network` | Red Docker `serverhub-edge` | Se crea solo si falta |
| `caddy` | Contenedor Caddy con volúmenes y Caddyfile | Se omite si el contenedor está sano |
| `firewall` | UFW/firewalld: permite SSH real y 80/443, activa el gestor | No repite reglas |
| `deploy-user` | Usuario `deploy` y grupo `docker` | No recrea, asegura el grupo |

- En Windows/macOS el comando responde "Preparación automática solo está
  disponible en Linux", sin efectos.
- Si el preflight encuentra un bloqueo (puerto 80/443 ocupado por otro
  servicio, menos de 1 GB de RAM, disco bajo), la ejecución queda `BLOCKED`
  y no se toca nada.
- SELinux en enforcing etiqueta los volúmenes de Caddy con `:Z`.

**Verificación:** unitarias de argumentos, detección e idempotencia; el agente
se gatea por versión mínima.

## 3.3 — Backend: state machine y orquestación

- Estados de preparación: `RUNNING|COMPLETED|FAILED|BLOCKED`.
- Estados de paso: `PENDING|RUNNING|COMPLETED|FAILED|BLOCKED|SKIPPED`.
- Reintento por paso, job de limpieza de pasos vencidos, hook `PREPARE_SERVER`
  igual que `UPDATE_AGENT`, variables `PREPARATION_STEP_TIMEOUT_MS` y
  `AGENT_MIN_VERSION`.
- Migración `server_preparations` y `server_preparation_steps`.
- Agente 1.1.0 publicado y firmado.

## 3.4 — Panel frontend

- `ServerPreparationPanel.jsx`, `preparationService.js`, pestaña en
  `ServerAdmin.jsx`, estilos `prep-*`, tests del servicio.
- El panel consulta el estado cada 2 s y los eventos del paso en curso.
- Botón **Revisar servidor** (solo `inspect`) y **Preparar servidor** (resto).
- Checklist con estado por paso y resultado del preflight.
- Log en vivo por polling cada 2 s.
- **Reintentar** solo en el paso fallido o bloqueado.
- Confirmación explícita antes de aplicar cambios.

## 3.5 — Ubuntu y documentación

**Verificación real requerida**

- Preflight en Ubuntu: distro, RAM, disco, puertos, Docker, Caddy, firewall,
  SELinux, puerto SSH.
- Preparación completa + `docker run --rm hello-world`.
- Idempotencia en una segunda ejecución.
- Muerte del agente a mitad de un paso: job de limpieza y reintento.
- Comprobación externa de 80/443/SSH y firewall.

**Documentación**

- `DOCUMENTACION.md`: pasos, adaptadores, riesgos y qué hace cada botón.
- `ARCHITECTURE.md`: flujo comando por paso + eventos.
- `README.md`: requisitos y resultado esperado.
- `backend/.env.example`: variables nuevas.
- Roadmap: estado de Fase 3, resultados por distro, desviaciones y
  validaciones que siguen pendientes.

## Próximas fases (roadmap)

Objetivo del producto: que una persona sin conocimientos de administración de
VPS pueda instalar ServerHub, desplegar sus aplicaciones y gestionar bases de
datos, dominios, SSL y tareas programadas sin tocar la terminal.

Fase 3 quedó validada en el alcance ejecutado sobre Ubuntu 26.04.1 y Fedora
Server 45. La campaña del 11 al 19 de diciembre de 2026 confirmó la preparación
idempotente, las aplicaciones y Compose/rollback en ambas distribuciones; en
Fedora también confirmó SELinux `Enforcing` aplicado por Docker. El informe
detallado registra los casos, las correcciones y las desviaciones.

Esta validación no certifica Ubuntu 24.04 ni equivale a la pasada final de
extremo a extremo del producto. Fedora se probó con 2 GB de RAM (el plan
original pedía 4 GB). La pasada de humo de Ubuntu con el agente 1.1.12 sigue
siendo una recomendación, no un bloqueo para el alcance validado.

### Fase 0 — Instalación sin fricción

Es la fase bloqueante: sin ella el resto no se puede probar con usuarios
reales, porque hoy el agente exige Node 18+ instalado a mano.

Estado: cerrada en Ubuntu 26.04.1 y validada de extremo a extremo con el
agente 1.1.4. El instalador de un solo comando (`/api/agent/install.sh`)
descarga la última versión publicada, verifica su SHA-256, instala Node 18+ si
falta y deja el servicio activo; la UI muestra el comando al crear el servidor
y en la pestaña **Instalación**. La deuda de memoria y failover quedó resuelta
en 1.1.4: fetch nativo, `systeminformation` cargado en la primera consulta,
límite de heap `--max-old-space-size=192` y URLs de respaldo con reintento.

- `install.sh` autónomo: detectar distro (Ubuntu, Debian, Fedora, RHEL, Alma,
  Rocky), instalar Node 18+ si falta y verificar la firma del paquete.
- Instalación en un solo comando copiable desde la UI: descarga, servicio
  systemd y registro con `--registration-key`.
- Ajustes automáticos de firewall y SELinux; mensajes de error en lenguaje
  llano con la acción concreta a tomar.
- **Optimización de RAM del agente (hecho en 1.1.4)**: Axios → `fetch` nativo, lazy-load de
  `systeminformation`, `--max-old-space-size=192` en la unidad systemd y frecuencias
  ya configurables (`heartbeatIntervalMs`, `statsIntervalMs`). Medido en la VM:
  RSS estable ~91 MB frente a ~71 MB de 1.1.3; la diferencia está en la carga
  completa de `systeminformation` tras el primer envío de métricas. Pendiente
  el bundling opcional si se quiere bajar más.
- **Resiliencia de conexión (hecho en 1.1.4)**: `apiUrl` con dominio (FQDN) y lista de
  URLs de respaldo con reintento. El instalador acepta `--api-fallback-url`
  (repetible); el agente recuerda la última URL que respondió y prueba las demás
  ante un error de red o 502/503/504. Verificado en la VM apagando la principal.

### Fase 4 — Motor de despliegue Docker

Implementado hasta ahora: base de datos, API, canal de comandos, panel
administrativo, despliegue de imágenes públicas, build desde repositorios
públicos de GitHub por HTTPS y privados por SSH mediante deploy keys Ed25519
de solo lectura generadas en el agente, y despliegue desde ZIP subido desde el
navegador. Git y ZIP requieren `Dockerfile` en la raíz. El ZIP tiene un límite
de 100 MiB, se transfiere en streaming y se extrae con límites y validación de
rutas. La clave privada permanece en el servidor y se elimina al borrar la
aplicación; el panel solo recibe y muestra la clave pública para registrarla
en GitHub. Los builds transmiten eventos de progreso y pueden esperar a que el
healthcheck del nuevo contenedor esté saludable antes de sustituir el activo.
Docker Compose con texto `docker-compose.yml` validado y proyectos aislados ya está disponible.
Los repositorios y ZIP de Node pueden generar una plantilla temporal Express o Vite cuando
no existe `Dockerfile`. El enrutado por dominio con Caddy y TLS automático ya está disponible.
El panel admite iniciar, parar, reiniciar y rollback; Compose conserva el último texto
desplegado correctamente para restaurarlo. Las variables cifradas y los volúmenes tienen
editores JSON de reemplazo completo.

El corazón del PaaS. Entidad nueva: **aplicación**, no contenedor suelto.

- Tres caminos de creación: imagen pública (`pull` + `run`), repositorio
  Git/ZIP (`build` + `run`) y `docker-compose.yml` (`up`).
- Ciclo de vida: desplegar, redesplegar, parar, arrancar, reiniciar, logs en
  vivo, historial de despliegues, rollback y eliminación.
- Por aplicación: variables de entorno cifradas, puertos internos, volúmenes,
  límites de CPU/RAM, política de reinicio y healthcheck.
- Enrutado dominio → contenedor con TLS automático mediante el Caddy del edge.
- Tablas `applications`, `deployments`, `env_vars`, `app_domains` y
  `app_volumes`; comandos `APP_CREATE`, `APP_DEPLOY`, `APP_LOGS`,
  `APP_RESTART`, `APP_ROLLBACK` y `APP_REMOVE` sobre el canal de eventos ya
  existente.
- La UI nunca envía comandos de shell: el backend traduce la intención a una
  operación parametrizada y firmada. Sin endpoint de ejecución arbitraria.

### Fase 6 — Primera entrega de bases de datos gestionadas

El alcance vigente es PostgreSQL 16/17 en un contenedor Linux, con volumen
persistente, red Docker privada local, sin puerto publicado y backups
manuales. Solo conecta aplicaciones no-Compose del mismo VPS. No ofrece aún
servidores dedicados, conexión entre VPS, acceso desde clientes externos,
retención automática ni migración asistida. Consulta el
[roadmap de aprovisionamiento](../ServerHub%20%E2%80%94%20Roadmap%20de%20aprovisionamiento.md)
para el alcance y estado de validación.

### Fases 7–11 — Topología y evolución de bases

- **Fase 7:** perfiles de servidor (completo, aplicaciones, base de datos) y
  conectividad privada entre VPS del cliente; ServerHub coordina, pero no
  provee nodos centrales, gateways ni relays. No abrir PostgreSQL a Internet
  por defecto.
- **Fase 8:** endurecimiento de producción, backups programados y externos,
  retención, monitoreo y restauración probada.
- **Fase 9:** runtime nativo opcional para que Docker no sea requisito
  universal, sin sobrescribir instalaciones existentes.
- **Fase 10:** asistente de migración PostgreSQL con preflight, restauración
  de ensayo, validación y corte reversible.
- **Fase 11:** replicación y migraciones grandes con una ventana de
  interrupción medida; no prometer downtime casi cero antes de probarlo.

Las capacidades de Cron, FTP y correo quedan como backlog independiente,
sin fase asignada en el roadmap vigente. La gestión de dominios y TLS
pertenece a la fase de aplicaciones; la funcionalidad existe, aunque algunas
pruebas reales siguen aplazadas.

### Transversal a todas las fases

- Onboarding de tres pasos: conectar servidor → crear aplicación → conectar
  dominio.
- Estados claros con botón **Reintentar** en cada fallo.
- Diagnóstico automático de causas frecuentes (puerto ocupado, DNS mal, disco
  lleno, agente caído).
- Backups activados por defecto, no escondidos en opciones avanzadas.
- Auditoría de quién desplegó qué.

### Validación final

La validación de producto completo se hará cuando las fases posteriores estén
implementadas (es distinta de las pruebas parciales ya realizadas):

- Repetir el flujo completo en Fedora con SELinux en `Enforcing`; la
  preparación, aplicaciones y Compose/rollback ya están validados allí.
- Ubuntu 24.04, además de Ubuntu 26.04.1.
- Flujo de topología: instalar y preparar VPS separados para aplicación y
  base de datos, conectarlos por la red privada y verificar persistencia,
  backup, restauración y bloqueo de acceso no autorizado.
- Migrar una base PostgreSQL representativa mediante el asistente y demostrar
  validación previa, corte y rollback. Las migraciones de baja interrupción
  solo se certifican después de implementar replicación.
- G4 (repositorio privado real) y el dominio/TLS real siguen aplazados hasta
  que se retomen expresamente esas pruebas.

## Riesgos

- **Bloqueo por firewall:** reglas antes de habilitar y puerto SSH real
  detectado.
- **Puertos ocupados:** el preflight bloquea antes de tocar Caddy.
- **Paquetes que piden reinicio:** se informa; no se reinicia solo.
- **Agente viejo:** gate de versión, no un fallo a mitad.
- **Agente que muere a mitad:** job de limpieza y reintento por paso.
- **Fedora:** validada en Server 45 con SELinux `Enforcing`, Docker con soporte
  SELinux y volúmenes etiquetados. La campaña usó 2 GB de RAM, por debajo de
  los 4 GB previstos.
- **Ejecución de código por diseño:** el despliegue de aplicaciones exige
  permisos de administrador, auditoría y aislamiento por contenedor.
- **Correo entrante:** el puerto 25 suele estar bloqueado en los VPS; por eso
  el alcance inicial es SMTP relay y no buzones completos.
- **VPS de 1 GB:** con agente, base de datos y aplicación, la RAM es el recurso
  escaso; de ahí la optimización de la Fase 0.
- **Caddy como punto único:** si el edge cae, caen todos los dominios.
- **Un solo servidor (estado actual):** las apps y bases gestionadas todavía
  no se conectan entre VPS; la topología multi-nodo está planificada en las
  fases 7–11 del roadmap.

## Orden de ejecución

1. Capturar baseline y anotarlo.
2. 3.1 Eventos.
3. 3.2 Agente.
4. 3.3 Backend.
5. 3.4 Panel.
6. 3.5 Ubuntu y documentación.
7. Fase 3 validada en Ubuntu 26.04.1 y Fedora Server 45 dentro del alcance
   probado; Ubuntu 24.04 y la repetición del flujo completo quedan para la
   validación final del proyecto.

## Primera validación real: Ubuntu, 19 de noviembre de 2026

Validado el 19 de noviembre de 2026 sobre una VM Ubuntu 26.04.1 LTS
("resolute", 1.7 GB RAM, 12 GB de disco, VirtualBox con NAT en el puerto
2222 para SSH).

- Agente actualizado de 1.0.1 a 1.1.0 y luego a 1.1.1 mediante el canal de
  actualización firmado (`SUCCESS`, online en ~15 s).
- Inspección: preflight OK, SSH en 22, sin Docker/Caddy, UFW instalado pero
  inactivo, SELinux deshabilitado.
- Primer `FULL` completó los 8 pasos:
  - `inspect` y `packages` (51 paquetes actualizados).
  - `docker`: Docker CE 29.10.0 y Compose 5.8.0 desde el repositorio oficial.
  - `docker-service`: servicio habilitado y activo.
  - `edge-network`: red `serverhub-edge` creada.
  - `caddy`: contenedor `serverhub-caddy` en 80/443, respuesta
    "ServerHub edge listo" en HTTPS.
  - `firewall`: UFW activo con 22/tcp, 80/tcp y 443/tcp.
  - `deploy-user`: usuario `deploy` en el grupo `docker`.
- `docker run --rm hello-world` completó correctamente.
- Segundo `FULL` completó en 15 s sin repetir trabajo
  (`docker` y `edge-network` omitidos, Caddy omitido, `deploy-user` no
  recreado).
- El agente se detuvo a mitad del paso `packages`; el job de limpieza lo
  marcó `FAILED` tras 45 s con `PREPARATION_STEP_TIMEOUT_MS=45000` y el
  reintento del mismo paso completó la preparación.
- El preflight de disco pasó de un umbral fijo de 5 GB a 3 GB bloqueantes
  con aviso por debajo de 5 GB, para que una VM de 12 GB pueda completar
  la preparación tras instalar Docker.
- Ubuntu 24.04 no se pudo validar porque la VM disponible es 26.04.1;
  la receta usa el codename real en el repositorio de Docker, por lo que
  no se esperan cambios.
- En este corte Fedora seguía pendiente por falta de VM. Esa situación quedó
  superada por la campaña real Ubuntu/Fedora del 11 al 19 de diciembre de
  2026, documentada en
  `docs/informe-pruebas-reales-ubuntu-fedora.md`.
- Estado de pruebas al cierre: backend 163 unitarias + 389 integración,
  agente 140 (137 pass, 3 skip), frontend 22, `lint:comments` OK
  (21 ficheros, ningún bloque mayor de 12 líneas).

## Estado actualizado de Fase 3

La campaña posterior obtuvo PASS en preparación e idempotencia para Ubuntu
26.04.1 y Fedora Server 45, y en aplicaciones y Compose/rollback en ambas.
Fedora mantuvo SELinux `Enforcing`; Docker reportó soporte SELinux y las
etiquetas de contenedor y volumen fueron verificadas. El agente final de la
campaña fue 1.1.12. La matriz completa y las limitaciones vigentes están en
`docs/informe-pruebas-reales-ubuntu-fedora.md`.

Siguen fuera de esta certificación Ubuntu 24.04 y la pasada final de extremo a
extremo del producto. La prueba de repo privado (G4) y la de dominio/TLS se
posponen explícitamente para más adelante; no son validaciones pendientes de
la preparación de Fase 3.
