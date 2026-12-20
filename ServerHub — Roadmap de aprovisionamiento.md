# ServerHub — Roadmap de aprovisionamiento

Nov 1, 2026 · @Edgard

## Visión

ServerHub pasa de monitorear VPS a **crear y operar entornos de producción con clics**: instalar el agente, preparar servidores y desplegar proyectos, pudiendo empezar en un VPS completo y separar después aplicaciones y bases de datos en servidores dedicados.

**Objetivo de producto:** Ubuntu y Fedora; apps, datos y servicios gestionados; conectividad privada entre VPS del cliente; y migraciones graduales que acompañen el crecimiento de proyectos. ServerHub es el plano de gestión: no alquila VPS, no aloja bases de datos del cliente ni opera nodos de VPN o relays. Las capacidades anotadas como futuras no se consideran disponibles hasta su implementación y prueba real.

**Fuera por ahora:** Kubernetes, varias réplicas del backend, Windows y otras distros. No se debe exponer una base de datos a Internet sin controles explícitos.

Orden de las fases, cada una apoyada en la anterior:

1. Limpieza rápida de riesgos.
2. Actualización remota del agente.
3. Preparar servidor (Docker, Caddy, firewall).
4. Apps desde GitHub, con dominio y HTTPS.
5. Auto-despliegue al hacer push.
6. Primera entrega de bases de datos gestionadas (PostgreSQL local al VPS).
7. Servidores por función y conectividad privada usando infraestructura del cliente.
8. Preparación de base de datos dedicada para producción.
9. Runtime nativo opcional para no exigir Docker.
10. Asistente de migración de bases de datos existentes.
11. Escalado de migraciones grandes y baja interrupción.

## Definición de terminado

Una tarea solo se marca terminada si cumple las **tres** condiciones. Si falta una, sigue abierta.

1. **No rompe lo que ya funciona.** Antes de empezar se anota el estado base (tests, lint, build y pruebas E2E en verde). Al terminar todo sigue igual o mejor: lo nuevo se suma y el comportamiento anterior se mantiene.
2. **Prueba real, no solo tests.** Se ejecuta el camino completo con el sistema montado: backend, base de datos, agente y panel, en una VM Ubuntu y otra Fedora cuando la tarea toque el servidor. Se mira el resultado (respuesta, efecto en el VPS) y también el caso de fallo. Se anota en una línea qué se comprobó.
3. **Documentación corta y precisa.** Explica el porqué en lenguaje simple, con detalle solo donde hace falta. Regla medible: en cada tarea, las líneas de documentación (comentarios y markdown) **nunca superan** las líneas de código añadidas. Se comprueba con `git diff --numstat` y el script `lint:comments` que ya existe.

Al cerrar cada tarea se añade una fila al registro del plan: fecha, tarea, qué se probó de verdad.

## Decisiones tomadas

| Tema | Decisión | Motivo |
| --- | --- | --- |
| Ejecución de apps | Docker Compose | Cada proyecto va aislado, igual en Ubuntu y Fedora |
| HTTPS y dominios | Caddy en contenedor | Pide y renueva el certificado solo; no depende de la distro |
| Código | Repositorio de GitHub | El zip y el stream quedan como respaldo manual |
| Construcción | En el VPS al inicio | Es lo más simple; más adelante, GitHub Actions y un registro de imágenes |
| Secretos | Cifrados en el panel, fuera del repo | El agente los inyecta al contenedor |
| Distros | Ubuntu 22.04/24.04 y Fedora | Adaptadores `apt`/`dnf` y `ufw`/`firewalld` dentro del agente |
| Actualizar el agente | Paquete firmado con Ed25519 | Un backend comprometido no puede instalar código ajeno en los VPS |
| Topología de servicios | VPS completo o separado por función, unidos directamente o por la VPN del cliente | Permite crecer y migrar sin que ServerHub provea infraestructura de tránsito |
| Acceso a bases | Privado por defecto; acceso externo explícito y restringido | PostgreSQL no debe quedar abierto a Internet por conveniencia |

## Fase 1 — Limpieza rápida

Cerrar los riesgos que ya detectamos antes de construir encima. Sin dependencias.

**Entregables**

- Borrar `serverhub-agent/src/logs/app.log`, que guarda un token de agente completo, y regenerar ese agente.
- `trust proxy` configurable con la variable `TRUST_PROXY`, apagado por defecto.
- El backend aborta al arrancar si falta `JWT_SECRET`.
- Quitar `config/ssh.js`, `ssh.service.js` y las variables `SSH_*` (hoy ningún archivo los importa).
- Actualizar las secciones 11 y 12 de `DOCUMENTACION.md`.

**Prueba real**

- Arrancar sin `JWT_SECRET`: no arranca y dice por qué.
- Backend detrás de un proxy local con `X-Forwarded-For`: el límite de peticiones cuenta por IP real.
- Login, dashboard y panel administrativo siguen funcionando en el navegador.

**Terminada cuando** las pruebas E2E del backend y del agente quedan igual o mejor que el estado base, y las tres pruebas reales pasan.

## Fase 2 — Actualización remota del agente

Actualizar el agente de cualquier VPS desde el panel, sin SSH y sin riesgo de dejarlo caído. Depende de la fase 1.

**Flujo**

1. Publicas una versión desde tu PC con un script: genera el paquete `.tar.gz` y lo firma con tu clave privada Ed25519. La clave pública viaja en el agente desde su instalación.
2. En el panel pulsas Actualizar en un servidor; exige sesión administrativa.
3. El agente descarga el paquete, verifica SHA-256 y firma, y aborta si algo no coincide.
4. Guarda la versión actual como respaldo, instala la nueva y reinicia el servicio.
5. Si en 60 segundos no envía un heartbeat con la versión nueva, se restaura la anterior y el panel muestra el fallo.

**Entregables:** comando `UPDATE_AGENT`, versión del agente visible en el panel, script de publicación, estado de la actualización en vivo y bloqueo de versiones más viejas salvo rollback explícito.

**Prueba real** (agente real instalado con `install.sh` en una VM Ubuntu y otra Fedora)

- Actualizar de 1.0.0 a 1.0.1 y ver la versión nueva en el panel.
- Paquete con la firma alterada: el agente lo rechaza y no cambia nada.
- Versión firmada que no arranca: vuelve sola a la anterior.
- Corte de red a mitad de la descarga: el agente sigue como estaba.

**Terminada cuando** las cuatro pruebas pasan en ambas distros y el resto de comandos del agente (archivos, servicios, procesos) siguen respondiendo.

## Fase 3 — Preparar servidor

Un botón que deja un VPS limpio listo para alojar apps. Depende de la fase 2, porque la capacidad nueva llega al agente por actualización.

**Entregables**

- Revisión previa: distro y versión, RAM, disco libre, puertos 80 y 443, Docker instalado.
- Pasos que se pueden repetir sin dañar nada: actualizar paquetes, instalar Docker, levantar Caddy en una red Docker propia, abrir en el firewall solo 22, 80 y 443, crear el usuario de despliegue.
- Adaptadores dentro del agente: `apt` o `dnf`, `ufw` o `firewalld`, y etiquetas de SELinux (`:Z`) en Fedora.
- Asistente en el panel con el estado de cada paso, el log en vivo y reintento.

**Prueba real ejecutada** (campaña del 11 al 19 de diciembre de 2026)

- Ubuntu 26.04.1 y Fedora Server 45: preparación completa,
  `docker run --rm hello-world` y segunda ejecución idempotente.
- Ubuntu: muerte del agente a mitad de un paso, limpieza del paso vencido y
  reintento satisfactorio.
- Fedora: SELinux permaneció en `Enforcing`; Docker aplicó las etiquetas de
  contenedor y volumen.
- Aplicaciones y Compose/rollback también pasaron en ambas distribuciones.

La evidencia detallada está en
[`docs/informe-pruebas-reales-ubuntu-fedora.md`](docs/informe-pruebas-reales-ubuntu-fedora.md).
Fedora se probó con 2 GB de RAM, no con los 4 GB previstos. Ubuntu 24.04 no se
certificó. El informe confirma las reglas locales de firewall; no presenta una
comprobación externa completa de puertos. La pasada final del producto queda
para cuando estén listas las demás fases.

## Fase 4 — Apps desde GitHub

Desplegar un repositorio con un clic, con su dominio y HTTPS. Es la fase más grande y depende de la 3.

**Entregables**

- Tablas nuevas: `apps` (repositorio, rama, puerto, dominio, estado), variables de entorno cifradas y `deployments` con su log.
- Repositorios públicos y privados; los privados usan una *deploy key* de solo lectura que genera el agente.
- Detección: usa el `Dockerfile` del repo; si no existe, aplica una plantilla para Node/Express o Vite/React.
- Validaciones previas: el DNS apunta a la IP del VPS, los puertos están libres, las variables requeridas están definidas.
- Despliegue sin caída: construye la imagen, levanta el contenedor nuevo, espera la ruta de salud, cambia la ruta en Caddy y conserva el anterior para volver atrás.
- Panel con logs del build y de la app, y botón Rollback.

**Prueba real**

- Desplegar tu sistema real (React + Express) con un dominio de prueba y abrirlo por HTTPS desde fuera.
- Desplegar una versión con la ruta de salud rota: el tráfico sigue en la anterior.
- Rollback desde el panel.
- Repositorio privado con *deploy key*.
- Dominio con DNS mal configurado: mensaje claro y no se pide el certificado.

**Terminada cuando** las cinco pruebas pasan en Ubuntu y Fedora, y la fase 3 sigue funcionando.

## Fase 5 — Auto-despliegue

Que un push a la rama despliegue solo. Depende de la fase 4.

**Entregables**

- Sin URL pública: el agente consulta la rama con `git ls-remote` cada 60 segundos y despliega si cambió.
- Con URL pública: webhook de GitHub validado con `X-Hub-Signature-256`.
- Un solo despliegue a la vez por app, con cola, y un interruptor para pausar el auto-despliegue.

**Prueba real**

- Hacer push y ver el despliegue sin tocar el panel.
- Dos push seguidos: se encolan y no se pisan.
- Push que rompe el build: sigue sirviendo la versión anterior.
- Webhook con firma falsa: se rechaza.

**Terminada cuando** las cuatro pruebas pasan y el despliegue manual de la fase 4 funciona igual que antes.

## Fase 6 — Bases de datos como servicios

Crear una base de datos desde el panel y conectarla a una app. Depende de la fase 4. La primera entrega implementa PostgreSQL en Linux; MySQL/MariaDB y las funciones automatizadas quedan fuera de este alcance inicial.

**Entregables**

- PostgreSQL 16/17 en contenedor, con volumen persistente, red Docker interna propia y sin puerto publicado en el host.
- Contraseña generada automáticamente, almacenada cifrada y entregada como variable reservada al siguiente despliegue de una app no-Compose.
- Operaciones de ciclo de vida, backups manuales locales descargables y restauración con backup previo.
- Migración manual `backend/migrations/20261219_phase6_managed_postgresql.sql`; agente Linux 1.2.0 o superior.

**Pendiente de esta fase**

- Validación end-to-end real en Ubuntu y Fedora: crear, conectar una app, reiniciar, respaldar, descargar, restaurar y eliminar.
- Publicar e instalar el paquete firmado del agente 1.2.0 antes de probarlo en VPS reales.
- Decidir e implementar programación y retención de backups; estas capacidades no están en la primera entrega.
- MySQL/MariaDB y conexión de aplicaciones Docker Compose se posponen.
- El procedimiento detallado está en [`docs/plan-pruebas-postgresql-gestionado.md`](docs/plan-pruebas-postgresql-gestionado.md).

**Prueba real**

- Tras completar los puntos pendientes, ejecutar las pruebas en Ubuntu y Fedora, incluida la persistencia tras reiniciar y que el puerto de base no sea accesible desde fuera.

**Terminada cuando** las pruebas reales pasan en ambas distribuciones y el despliegue de apps de la fase 4 sigue intacto. Los tests automatizados actuales no sustituyen esta validación.

## Fase 7 — Servidores por función y conectividad privada

Permitir empezar con un VPS completo o asignar capacidades de aplicación y base de datos a servidores distintos. ServerHub coordina la configuración, pero no transporta tráfico ni provee gateways, relays o servidores VPN.

**Entregables**

- Perfil/capacidades visibles por servidor: completo, aplicaciones o base de datos; mantener la opción de cambiar la topología sin reinstalar el proyecto.
- Conectividad directa entre VPS usando direcciones e infraestructura del cliente; como opción, integración con una VPN/overlay que el cliente opere o contrate.
- Si se implementa WireGuard, instalar y configurar los peers en los VPS del cliente; las claves privadas permanecen en sus nodos y el tráfico no atraviesa infraestructura de ServerHub.
- Descubrimiento/intercambio autenticado de configuración como plano de control, claramente separado del plano de datos. No incluir un nodo central, gateway, relay ni servicio de tránsito operado por ServerHub.
- Declarar requisitos de conectividad: endpoints alcanzables y puertos permitidos; para redes detrás de NAT o sin conectividad directa, requerir la VPN del cliente o configuración de red propia, sin fallback a un relay de ServerHub.
- Conectividad desde contenedores de apps al endpoint privado de un servidor DB diferente; actualizar la asociación para que no exija `app.agent_id = db.agent_id`.
- Firewall con política de denegación por defecto y reglas limitadas a los pares autorizados; no publicar 5432 en la interfaz pública.
- Definir aparte si se ofrecerá conexión desde equipos externos: VPN del cliente o endpoint con TLS y allowlist, siempre opt-in.

**Prueba real**

- Desplegar app y PostgreSQL en VPS distintos, conectarlos por la red privada y verificar consultas tras reiniciar ambos.
- Confirmar que un servidor no autorizado no llega a la base y que el puerto no queda expuesto públicamente.
- Desconectar/eliminar una asociación y comprobar que la ruta y credenciales dejan de servir.

**Terminada cuando** la separación funciona de extremo a extremo en Ubuntu y Fedora, con controles de red comprobados desde fuera, tráfico exclusivamente por infraestructura del cliente y sin romper el modo completo de un solo VPS.

## Fase 8 — Preparación de DB dedicada para producción

Convertir el VPS de base de datos en un servicio operable de forma segura, no solo en un contenedor conectado a una app.

**Entregables**

- Políticas de acceso por aplicación/cliente, usuarios y permisos separados, rotación de credenciales y TLS según el tipo de conexión.
- Backups programados, retención configurable y copia fuera del VPS; monitoreo de espacio, memoria, conexiones y estado de los backups.
- Restauraciones verificables y alertas ante backup fallido o disco cercano al límite.
- El modo externo, si se habilita, queda separado del modo privado y requiere reglas explícitas; nunca se habilita por defecto.

**Terminada cuando** las políticas y copias sobreviven a pérdida del VPS de base de datos y se comprueba una restauración real en un servidor limpio.

## Fase 9 — Runtime de base de datos sin Docker

Docker no debe ser un requisito universal para quien quiera dedicar un VPS a PostgreSQL. Añadir una alternativa nativa sin quitar el modo contenedor.

**Entregables**

- Selector de runtime por servidor/instancia: contenedor o servicio nativo soportado.
- Instalación y ciclo de vida mediante `systemd` y paquetes PostgreSQL en distribuciones certificadas.
- Detección de instalaciones existentes, rutas, versiones y puertos; no sobrescribir ni adoptar recursos existentes sin confirmación y un plan seguro.
- Reglas equivalentes de acceso, secretos, backups, actualización y restauración para ambos runtimes.

**Terminada cuando** instalación, operación, actualización y recuperación se validan en Ubuntu y Fedora, tanto en VPS limpio como con PostgreSQL preexistente.

## Fase 10 — Asistente de migración de PostgreSQL

Facilitar el traslado de proyectos existentes a una base ServerHub y separar su aplicación en otro VPS, sin prometer una migración transparente antes de medir sus requisitos.

**Entregables**

- Preflight de origen/destino: versión, tamaño, extensiones, roles, permisos, codificación, espacio disponible y ventana de interrupción.
- Flujo inicial de backup lógico, restauración de ensayo y reporte de validación antes de cambiar tráfico.
- Plan de corte con conexión de la aplicación, comprobaciones y rollback documentado al origen.
- Guardar estado y eventos para reanudar o diagnosticar una migración interrumpida; secretos protegidos y transferencia cifrada.

**Terminada cuando** una migración representativa se restaura y valida en un VPS dedicado, el corte es explícito y el rollback se demuestra con datos de prueba.

## Fase 11 — Migraciones grandes y baja interrupción

Para bases de gran tamaño, el backup y la restauración inicial pueden requerir una pausa larga. Esta fase evalúa y añade replicación continua antes del corte.

**Entregables**

- Sincronización incremental/replicación soportada para combinaciones de versiones y extensiones declaradas.
- Medición de retraso de replicación, criterios de consistencia y procedimiento de corte.
- Recuperación ante pérdida de conexión y rollback después de iniciar el corte.
- Límites claros: tamaño, RPO/RTO y downtime esperado; no anunciar alta disponibilidad hasta validar failover.

**Terminada cuando** una prueba de carga representativa acredita métricas de consistencia, recuperación y ventana de corte acordadas.

## Riesgos y preguntas abiertas

El mayor riesgo es que el agente corre como root con acceso a Docker: quien lo controle controla el VPS.

- **Control del agente.** Paquetes firmados, sesión administrativa para toda acción remota y registro en `audit_logs` de cada paso.
- **Construir en el VPS.** Un VPS de 1 GB de RAM puede quedarse sin memoria. La revisión previa avisa y se puede añadir swap; más adelante, construir en GitHub Actions.
- **Límites de Let's Encrypt.** Se limita la emisión por dominio; las pruebas usan su entorno *staging*.

**Preguntas abiertas**

- ¿Tu sistema ya tiene `Dockerfile`, o dejamos que el panel genere uno?
- ¿Tienes un dominio de prueba para validar HTTPS real?
- ¿Puedes tener a mano una VM Ubuntu y otra Fedora para las pruebas reales?
- ¿La conectividad de clientes externos será por VPN, por allowlist con TLS o ambas?
- ¿Qué motores/versiones y tamaños de bases deben cubrir la primera migración real?
- ¿Qué ventana de interrupción y pérdida de datos tolerarían los proyectos objetivo?

## Registro

| Fecha | Tarea | Prueba real |
| --- | --- | --- |
| 2026-11-01 | Fase 1 — Limpieza rápida | JWT_SECRET ausente rechaza el arranque; rate limit usa X-Forwarded-For con proxy configurado; E2E backend 81/81 y agente 12/12; login, dashboard y panel administrativo probados en navegador local; agente local 20 rotado y verificado. |
