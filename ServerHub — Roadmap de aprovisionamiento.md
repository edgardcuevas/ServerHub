# ServerHub — Roadmap de aprovisionamiento

Nov 1, 2026 · @Edgard

## Visión

ServerHub pasa de monitorear VPS a **crear el entorno de producción con clics**: instalas el agente en un VPS nuevo y, desde el panel, dejas listos Docker, HTTPS y tu app conectada a GitHub, sin escribir comandos.

**Dentro del alcance:** Ubuntu y Fedora, apps en Docker, dominio con HTTPS automático, despliegue desde GitHub, bases de datos simples.

**Fuera por ahora:** Kubernetes, varias réplicas del backend, Windows y otras distros.

Orden de las fases, cada una apoyada en la anterior:

1. Limpieza rápida de riesgos.
2. Actualización remota del agente.
3. Preparar servidor (Docker, Caddy, firewall).
4. Apps desde GitHub, con dominio y HTTPS.
5. Auto-despliegue al hacer push.
6. Bases de datos como servicios.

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

**Prueba real** (VM Ubuntu 24.04 y VM Fedora recién creadas)

- Preparar el servidor y comprobar que `docker run hello-world` funciona.
- Ejecutarlo una segunda vez: no cambia nada.
- Matar el proceso a mitad y reintentar: termina bien.
- Desde fuera de la VM, los puertos 80 y 443 responden y el resto están cerrados.

**Terminada cuando** las cuatro pruebas pasan en ambas distros y el monitoreo, los archivos y los servicios siguen funcionando igual.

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

Crear una base de datos desde el panel y conectarla a una app. Depende de la fase 4.

**Entregables**

- PostgreSQL y MySQL en contenedor, con volumen persistente, accesibles solo desde la red interna de Docker.
- Contraseña generada automáticamente e inyectada como variable de la app.
- Respaldos programados (volcado comprimido) con retención y botón de restaurar.

**Prueba real**

- Crear la base, conectar la app y reiniciar el VPS: los datos siguen ahí.
- Respaldar, borrar un dato y restaurar.
- Desde fuera del VPS, el puerto de la base no responde.

**Terminada cuando** las tres pruebas pasan y el despliegue de apps de la fase 4 sigue intacto.

## Riesgos y preguntas abiertas

El mayor riesgo es que el agente corre como root con acceso a Docker: quien lo controle controla el VPS.

- **Control del agente.** Paquetes firmados, sesión administrativa para toda acción remota y registro en `audit_logs` de cada paso.
- **Construir en el VPS.** Un VPS de 1 GB de RAM puede quedarse sin memoria. La revisión previa avisa y se puede añadir swap; más adelante, construir en GitHub Actions.
- **Límites de Let's Encrypt.** Se limita la emisión por dominio; las pruebas usan su entorno *staging*.

**Preguntas abiertas**

- ¿Tu sistema ya tiene `Dockerfile`, o dejamos que el panel genere uno?
- ¿Tienes un dominio de prueba para validar HTTPS real?
- ¿Puedes tener a mano una VM Ubuntu y otra Fedora para las pruebas reales?

## Registro

| Fecha | Tarea | Prueba real |
| --- | --- | --- |
| 2026-11-01 | Fase 1 — Limpieza rápida | JWT_SECRET ausente rechaza el arranque; rate limit usa X-Forwarded-For con proxy configurado; E2E backend 81/81 y agente 12/12; login, dashboard y panel administrativo probados en navegador local; agente local 20 rotado y verificado. |
