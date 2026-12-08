# Plan de pruebas reales: Ubuntu y Fedora

Plan para validar la preparación de servidor y el motor de aplicaciones de
ServerHub. Se prueba primero la VM Ubuntu existente; después se repite el
flujo desde cero en una VM nueva con Fedora Server 45.

La prueba de dominio y TLS es opcional: actualmente no hay un dominio
disponible. Su ausencia no bloquea las pruebas restantes, pero debe quedar
registrada como validación pendiente, no como aprobada.

## Alcance y criterios

- No usar servidores de producción ni credenciales reales.
- Probar en una VM aislada o snapshot que se pueda restaurar.
- Registrar para cada caso: fecha, distro y versión, resultado esperado,
  resultado observado, estado final y referencia a logs o captura.
- Un caso pasa solo si el resultado observado coincide con el esperado. Si
  falla, registrar el error, corregirlo y repetir el caso afectado.
- La validación en Fedora se hace con SELinux en `Enforcing`; no desactivarlo
  para hacer pasar las pruebas.
- Confirmar que backend, frontend y agente ejecutados corresponden al mismo
  código que se quiere validar. No asumir que una versión publicada del agente
  contiene cambios locales recientes.

## Preparación común

Antes de probar cada sistema:

- [ ] Crear snapshot o punto de restauración de la VM.
- [ ] Asignar como mínimo 2 CPU, 4 GB de RAM y 30 GB de disco.
- [ ] Confirmar que el agente está online y que la versión ejecutada es la
  esperada.
- [ ] Aplicar manualmente la migración
  `backend/migrations/20261128_phase4_applications.sql` en la base de pruebas.
- [ ] Preparar aplicaciones, repositorios y secretos ficticios para las
  pruebas. No incluir secretos sensibles en un Compose de prueba.
- [ ] Para probar conectividad externa, confirmar que la red permite alcanzar
  el backend y el servidor de pruebas.

## Fase 1 — Ubuntu: verificación de la preparación

Usar primero la VM Ubuntu disponible, documentada previamente como Ubuntu
26.04.1 LTS. No reinstalarla ni borrar datos: tomar un snapshot y comprobar
el estado actual.

- [ ] Confirmar distro, versión, RAM, disco, agente online y puerto SSH real.
- [ ] Confirmar Docker, Compose, red `serverhub-edge`, Caddy y firewall.
- [ ] Ejecutar `docker run --rm hello-world`.
- [ ] Ejecutar de nuevo la preparación completa.
- [ ] Verificar idempotencia: no duplica reglas ni recrea servicios sanos.
- [ ] Confirmar que el agente sigue online y que el panel conserva los estados
  correctos.

**Resultado esperado:** la preparación termina sin errores, Docker funciona y
una segunda ejecución no daña ni duplica la configuración.

## Fase 2 — Ubuntu: despliegue y operaciones de aplicaciones

Usar aplicaciones de prueba aisladas y comprobar el estado desde el panel y
desde Docker.

- [ ] Crear y desplegar una aplicación desde una imagen pública.
- [ ] Consultar los logs y comprobar que el historial de despliegues se guarda.
- [ ] Parar y volver a iniciar la aplicación desde el panel.
- [ ] Reiniciarla y confirmar que el estado vuelve a `RUNNING`.
- [ ] Añadir variables de entorno ficticias, guardar y redesplegar.
- [ ] Añadir un volumen nombrado y comprobar que los datos sobreviven al
  redespliegue.
- [ ] Eliminar una variable y un volumen usando los editores del panel;
  confirmar que el reemplazo completo coincide con lo guardado.
- [ ] Crear una aplicación desde un repositorio público con `Dockerfile`.
- [ ] Probar un repositorio privado de GitHub con deploy key de solo lectura.
- [ ] Subir un ZIP válido y comprobar la extracción y el build.
- [ ] Probar la generación de plantilla Node solo con un proyecto de prueba
  compatible y sin `Dockerfile`.

**Resultado esperado:** el panel, la API y el estado real de los contenedores
coinciden; los cambios de variables y volúmenes se aplican al redesplegar.

## Fase 3 — Ubuntu: Compose, errores y rollback

- [ ] Crear una aplicación Compose con un servicio simple y desplegarla.
- [ ] Consultar logs y probar parar, iniciar, reiniciar y eliminar.
- [ ] Desplegar Compose V1 y después V2.
- [ ] Ejecutar rollback y comprobar que se restaura V1, queda en ejecución y
  la aplicación vuelve a `RUNNING`.
- [ ] Intentar rollback sin una versión previa y confirmar un error explícito,
  sin marcar la acción como exitosa.
- [ ] En una aplicación con healthcheck, desplegar una versión sana y después
  una versión que falle el healthcheck.
- [ ] Verificar que la versión sana permanece activa tras el fallo.
- [ ] Probar Compose inválido y comprobar que el agente devuelve un fallo
  visible, sin éxito falso en el panel.

**Resultado esperado:** se conserva una versión operativa cuando un build o
healthcheck falla; Compose puede restaurar una versión anterior.

## Fase 4 — Ubuntu: dominio y TLS (opcional)

Esta fase se omite si no hay un dominio de pruebas. No configurar dominios
reales ajenos ni depender de ellos.

- [ ] Cuando haya un dominio, apuntarlo a la IP pública del servidor y esperar
  a que el DNS resuelva correctamente.
- [ ] Asociar el dominio a una aplicación en ejecución y confirmar HTTPS desde
  un cliente externo.
- [ ] Probar un dominio que resuelva a una IP incorrecta y comprobar que el
  backend lo rechaza con un mensaje claro.

**Estado sin dominio disponible:** `PENDIENTE`, no probado. No bloquea los
casos de preparación, despliegue interno, variables, volúmenes ni rollback.

## Fase 5 — Cierre de Ubuntu

- [ ] Guardar resultados y evidencia de las fases 1–3.
- [ ] Anotar cualquier desviación, corrección y repetición.
- [ ] Dejar la prueba de dominio/TLS como pendiente si no hubo dominio.
- [ ] Si se quiere certificar Ubuntu 24.04 además de la VM disponible
  26.04.1, repetir como mínimo preparación y flujos críticos en Ubuntu 24.04.

No avanzar a Fedora con fallos conocidos de Ubuntu sin registrar. Si una
corrección modifica código compartido, repetir en Ubuntu los casos afectados
después de validarla en Fedora.

## Fase 6 — Fedora Server 45 desde cero

Instalar Fedora Server 45 en una VM nueva; no importar el disco ni la
configuración de Ubuntu. Usar la ISO x86_64 desde
[la página oficial de Fedora Server](https://fedoraproject.org/server/download).

- [ ] Confirmar Fedora Server 45 y que SELinux está en `Enforcing`.
- [ ] Registrar el puerto SSH real y el estado de `firewalld`.
- [ ] Instalar y registrar el agente mediante el flujo normal de instalación.
- [ ] Confirmar que el agente aparece online con la versión esperada.
- [ ] Ejecutar la preparación completa por primera vez.
- [ ] Confirmar Docker, Compose, Caddy, red `serverhub-edge`, SELinux y
  configuración de firewall.
- [ ] Ejecutar `docker run --rm hello-world`.
- [ ] Repetir la preparación y verificar idempotencia.
- [ ] Confirmar que SELinux continúa en `Enforcing` después de preparar.

**Resultado esperado:** Fedora queda preparada desde un estado limpio sin
desactivar SELinux y sin perder acceso SSH.

## Fase 7 — Fedora: repetir pruebas de aplicaciones

Repetir en Fedora Server 45 los mismos casos de las fases 2 y 3:

- [ ] Imagen pública y ciclo de vida desde el panel.
- [ ] Logs, historial, variables de entorno y volúmenes.
- [ ] Repositorio Git público y privado con deploy key de solo lectura.
- [ ] ZIP y plantilla Node compatible.
- [ ] Compose: despliegue, logs, parar, iniciar, reiniciar y eliminar.
- [ ] Rollback de Compose V2 a V1 y rollback sin versión anterior.
- [ ] Healthcheck fallido sin perder la versión sana.
- [ ] Confirmar etiquetas y acceso a volúmenes con SELinux enforcing.

**Resultado esperado:** los mismos flujos pasan que en Ubuntu y SELinux se
mantiene activo durante toda la prueba.

## Fase 8 — Comparación y resultado final

- [ ] Comparar los resultados de Ubuntu y Fedora caso por caso.
- [ ] Registrar las diferencias por gestor de paquetes, firewall, SELinux o
  comportamiento del agente.
- [ ] Repetir en ambas distros los casos afectados por correcciones comunes.
- [ ] Mantener dominio/TLS como pendiente explícito hasta disponer de un
  dominio y poder probar desde fuera del servidor.

### Estado de la campaña

| Sistema | Preparación | Aplicaciones | Compose/rollback | Dominio/TLS |
|---|---|---|---|---|
| Ubuntu disponible | Pendiente de ejecutar esta campaña | Pendiente | Pendiente | Opcional / pendiente |
| Fedora Server 45 | Pendiente de instalación | Pendiente | Pendiente | Opcional / pendiente |
