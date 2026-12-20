# Plan de pruebas reales: Ubuntu y Fedora

Plan para validar la preparación de servidor y el motor de aplicaciones de
ServerHub. Se prueba primero la VM Ubuntu existente; después se repite el
flujo desde cero en una VM nueva con Fedora Server 45.

Informe detallado de resultados:
[`informe-pruebas-reales-ubuntu-fedora.md`](informe-pruebas-reales-ubuntu-fedora.md).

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
- [x] Confirmar que el agente está online y que la versión ejecutada es la
  esperada.
- [x] Aplicar manualmente la migración
  `backend/migrations/20261128_phase4_applications.sql` en la base de pruebas.
- [x] Preparar aplicaciones, repositorios y secretos ficticios para las
  pruebas. No incluir secretos sensibles en un Compose de prueba.
- [x] Para probar conectividad externa, confirmar que la red permite alcanzar
  el backend y el servidor de pruebas.

## Fase 1 — Ubuntu: verificación de la preparación

Usar primero la VM Ubuntu disponible, documentada previamente como Ubuntu
26.04.1 LTS. No reinstalarla ni borrar datos: tomar un snapshot y comprobar
el estado actual.

- [x] Confirmar distro, versión, RAM, disco, agente online y puerto SSH real.
- [x] Confirmar Docker, Compose, red `serverhub-edge`, Caddy y firewall.
- [x] Ejecutar `docker run --rm hello-world`.
- [x] Ejecutar de nuevo la preparación completa.
- [x] Verificar idempotencia: no duplica reglas ni recrea servicios sanos.
- [x] Confirmar que el agente sigue online y que el panel conserva los estados
  correctos.

**Resultado esperado:** la preparación termina sin errores, Docker funciona y
una segunda ejecución no daña ni duplica la configuración.

## Fase 2 — Ubuntu: despliegue y operaciones de aplicaciones

Usar aplicaciones de prueba aisladas y comprobar el estado desde el panel y
desde Docker.

- [x] Crear y desplegar una aplicación desde una imagen pública.
- [x] Consultar los logs y comprobar que el historial de despliegues se guarda.
- [x] Parar y volver a iniciar la aplicación desde el panel.
- [x] Reiniciarla y confirmar que el estado vuelve a `RUNNING`.
- [x] Añadir variables de entorno ficticias, guardar y redesplegar.
- [x] Añadir un volumen nombrado y comprobar que los datos sobreviven al
  redespliegue.
- [x] Eliminar una variable y un volumen usando los editores del panel;
  confirmar que el reemplazo completo coincide con lo guardado.
- [x] Crear una aplicación desde un repositorio público con `Dockerfile`.
- [ ] Probar un repositorio privado de GitHub con deploy key de solo lectura.
- [x] Subir un ZIP válido y comprobar la extracción y el build.
- [x] Probar la generación de plantilla Node solo con un proyecto de prueba
  compatible y sin `Dockerfile`.

**Resultado esperado:** el panel, la API y el estado real de los contenedores
coinciden; los cambios de variables y volúmenes se aplican al redesplegar.

## Fase 3 — Ubuntu: Compose, errores y rollback

- [x] Crear una aplicación Compose con un servicio simple y desplegarla.
- [x] Consultar logs y probar parar, iniciar, reiniciar y eliminar.
- [x] Desplegar Compose V1 y después V2.
- [x] Ejecutar rollback y comprobar que se restaura V1, queda en ejecución y
  la aplicación vuelve a `RUNNING`.
- [x] Intentar rollback sin una versión previa y confirmar un error explícito,
  sin marcar la acción como exitosa.
- [x] En una aplicación con healthcheck, desplegar una versión sana y después
  una versión que falle el healthcheck.
- [x] Verificar que la versión sana permanece activa tras el fallo.
- [x] Probar Compose inválido y comprobar que el agente devuelve un fallo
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

- [x] Guardar resultados y evidencia de las fases 1–3.
- [x] Anotar cualquier desviación, corrección y repetición.
- [x] Dejar la prueba de dominio/TLS como pendiente si no hubo dominio.
- [ ] Si se quiere certificar Ubuntu 24.04 además de la VM disponible
  26.04.1, repetir como mínimo preparación y flujos críticos en Ubuntu 24.04.

No avanzar a Fedora con fallos conocidos de Ubuntu sin registrar. Si una
corrección modifica código compartido, repetir en Ubuntu los casos afectados
después de validarla en Fedora.

## Fase 6 — Fedora Server 45 desde cero

Instalar Fedora Server 45 en una VM nueva; no importar el disco ni la
configuración de Ubuntu. Usar la ISO x86_64 desde
[la página oficial de Fedora Server](https://fedoraproject.org/server/download).

- [x] Confirmar Fedora Server 45 y que SELinux está en `Enforcing`.
- [x] Registrar el puerto SSH real y el estado de `firewalld`.
- [x] Instalar y registrar el agente mediante el flujo normal de instalación.
- [x] Confirmar que el agente aparece online con la versión esperada.
- [x] Ejecutar la preparación completa por primera vez.
- [x] Confirmar Docker, Compose, Caddy, red `serverhub-edge`, SELinux y
  configuración de firewall.
- [x] Ejecutar `docker run --rm hello-world`.
- [x] Repetir la preparación y verificar idempotencia.
- [x] Confirmar que SELinux continúa en `Enforcing` después de preparar.

**Resultado esperado:** Fedora queda preparada desde un estado limpio sin
desactivar SELinux y sin perder acceso SSH.

## Fase 7 — Fedora: repetir pruebas de aplicaciones

Repetir en Fedora Server 45 los mismos casos de las fases 2 y 3:

- [x] Imagen pública y ciclo de vida desde el panel.
- [x] Logs, historial, variables de entorno y volúmenes.
- [ ] Repositorio Git público y privado con deploy key de solo lectura.
- [ ] ZIP y plantilla Node compatible.
- [x] Compose: despliegue, logs, parar, iniciar, reiniciar y eliminar.
- [x] Rollback de Compose V2 a V1 y rollback sin versión anterior.
- [x] Healthcheck fallido sin perder la versión sana.
- [x] Confirmar etiquetas y acceso a volúmenes con SELinux enforcing.

**Resultado esperado:** los mismos flujos pasan que en Ubuntu y SELinux se
mantiene activo durante toda la prueba.

Nota de cierre: Git/ZIP se validaron en Ubuntu y no se repitieron en Fedora por
alcance. G4 (repositorio privado con deploy key) no se probó; queda aplazado
para una campaña posterior.

## Fase 8 — Comparación y resultado final

- [x] Comparar los resultados de Ubuntu y Fedora caso por caso.
- [x] Registrar las diferencias por gestor de paquetes, firewall, SELinux o
  comportamiento del agente.
- [x] Revisar si hubo correcciones comunes que exigieran repetir casos en ambas
  distros; no se identificaron. Las correcciones posteriores a Ubuntu fueron
  específicas de Fedora.
- [x] Mantener dominio/TLS como pendiente explícito hasta disponer de un
  dominio y poder probar desde fuera del servidor.

Nota de cierre: las correcciones posteriores a la fase Ubuntu fueron
específicas de Fedora (dnf5, scriptlets RPM y SELinux en Docker), por lo que no
se repitió Ubuntu con el agente 1.1.12. Queda recomendada una pasada de humo
(preparación y apps) en Ubuntu con esa versión si se quiere certificar la
versión final también en Ubuntu.

### Estado de la campaña

| Sistema | Preparación | Aplicaciones | Compose/rollback | Git/ZIP | Dominio/TLS |
|---|---|---|---|---|---|
| Ubuntu disponible | PASS | PASS (15/15) | PASS (14/14) | PASS (12/13; G4 pendiente) | Opcional / pendiente |
| Fedora Server 45 | PASS | PASS (16/16) | PASS (14/14) | No repetido (validado en Ubuntu) | Opcional / pendiente |
