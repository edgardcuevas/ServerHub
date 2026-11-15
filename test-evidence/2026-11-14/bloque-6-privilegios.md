# Bloque 6 — Privilegios controlados (informe y propuesta)

Fecha: 2026-11-14
Estado: **Opción A aprobada y aplicada**. Se mantiene el usuario `root` por defecto y se
añadieron directivas de endurecimiento compatibles con la administración total. La
validación en la VM Ubuntu queda pendiente porque este entorno no tiene Hyper-V ni WSL.

## 1. Pregunta que responde este bloque

¿Puede el agente dejar de correr como `root` sin romper las funciones que ya existen?

Respuesta corta: **hoy no, no sin rediseñar el agente**. El agente ejecuta operaciones que
son, por definición, de administrador del sistema: arrancar y parar servicios, matar procesos
de otros usuarios, reiniciar la máquina, leer y escribir archivos de todo el sistema y
actualizarse a sí mismo dentro de `/opt`. Un usuario sin privilegios rompe esas operaciones.

La propuesta es, por tanto, en dos capas:

1. **Mantener `root`** como usuario del servicio (sin cambio funcional), y
2. **reducir el radio de daño** con directivas de systemd compatibles y con el
   confinamiento de rutas ya introducido en el Bloque 1 (`SERVERHUB_FILE_ROOTS`).

El cambio a usuario dedicado queda documentado como opción para despliegues de solo
monitorización, con la lista explícita de lo que deja de funcionar.

## 2. Inventario: qué hace el agente y qué privilegio exige

Fuente: `command-executor.service.js`, `service.service.js`, `process.service.js`,
`system.service.js`, `file.service.js`, `transfer.service.js`, `update.service.js`.

| Comando | Implementación | Privilegio real | ¿Funciona sin root? |
|---|---|---|---|
| `PING` | respuesta local | ninguno | Sí |
| `LIST_PROCESSES` | `ps -eo pid,comm` | lectura de `/proc` | Sí (nombre y PID) |
| `GET_PROCESS_DETAILS` | `systeminformation` / `ps` | lectura de `/proc/<pid>` | Parcial: los procesos de otros usuarios pueden ocultar campos |
| `CLASSIFY_PROCESS` | heurística local | ninguno | Sí |
| `GET_PROCESS_TREE` | árbol de `ps` | lectura de `/proc` | Parcial, igual que el anterior |
| `KILL_PROCESS` | `kill -9 <pid>` | `CAP_KILL` sobre procesos ajenos | **No** para procesos de otros usuarios |
| `START_PROCESS` | `spawn` del ejecutable indicado | identidad del servicio | Solo ejecutables a los que ese usuario tenga acceso |
| `LIST_SERVICES` | `systemctl list-units` / `service --status-all` | lectura | Sí |
| `GET_SERVICE_DETAILS` | `systemctl show` / `status` | lectura | Sí |
| `START_SERVICE` | `systemctl start` | root o polkit | **No** |
| `STOP_SERVICE` | `systemctl stop` | root o polkit | **No** |
| `RESTART_SERVICE` | `systemctl restart` | root o polkit | **No** |
| `FILE_BROWSER` | `readdir` / `stat` | `CAP_DAC_READ_SEARCH` según ruta | Solo rutas legibles por el usuario |
| `SEARCH_FILES` | recorrido de árbol | ídem | Solo rutas legibles |
| `DOWNLOAD_FILE` | `readFile` | ídem | Solo rutas legibles |
| `UPLOAD_FILE` | `writeFile` | `CAP_DAC_OVERRIDE` según ruta | Solo rutas escribibles |
| `CREATE_FOLDER` / `RENAME_FILE` / `DELETE_FILE` / `MOVE_FILE` | `mkdir` / `rename` / `unlink` / `rename` | ídem | Solo rutas escribibles |
| `DOWNLOAD_STREAM` / `UPLOAD_STREAM` | streams de archivo | ídem | Solo rutas legibles/escribibles |
| `GET_TECHNOLOGY_DISCOVERY` | ejecuta binarios y lee sistema | mixto | Parcial |
| `REBOOT_SERVER` | `reboot` / `shutdown /r` | `CAP_SYS_BOOT` | **No** |
| `UPDATE_AGENT` | escribe en `/opt/serverhub-agent` y `systemctl restart` | root | **No** (el directorio es `root:root`) |
| `DECOMMISSION` | borra credenciales y sale | dueño del fichero de credenciales | Sí, si el fichero es del usuario del servicio |

Conclusión: de los 26 comandos, **6 dependen de root de forma directa**
(`KILL_PROCESS` sobre procesos ajenos, `START_SERVICE`, `STOP_SERVICE`,
`RESTART_SERVICE`, `REBOOT_SERVER`, `UPDATE_AGENT`), **10 operaciones de archivos
dependen de la ruta** y **3 más** (`START_PROCESS`, `GET_PROCESS_DETAILS`,
`GET_PROCESS_TREE`) dependen de a qué procesos y ejecutables alcance el usuario.
El resto depende de root de forma indirecta porque el caso de uso es administrar todo
el servidor.

## 3. Estado antes de aplicar la Opción A

`serverhub-agent/systemd/serverhub-agent.service`:

```
User=@SERVICE_USER@
Group=@SERVICE_GROUP@
```

`install.sh` fija `SERVICE_USER="root"` por defecto y avisa si se cambia con `--user`.
El directorio de instalación se instala como `root:root`; solo `src/logs` y `src/runtime`
se ceden al usuario del servicio. Las credenciales viven en `/var/lib/serverhub` con
`0750` y el fichero con `0600`.

Riesgo actual: si el backend o la firma del agente se comprometen, el atacante obtiene
ejecución como root en todos los servidores administrados. El Bloque 1 ya limita el
movimiento lateral por rutas (`..`, NUL, symlinks y `SERVERHUB_FILE_ROOTS`), pero no
limita servicios, procesos, reinicio ni actualización.

## 4. Opciones evaluadas

### Opción A — Mantener root y añadir sandbox de systemd (recomendada)

No cambia el comportamiento. Añade directivas que reducen el daño sin quitar capacidades
necesarias.

| Directiva | Efecto | Compatibilidad | Riesgo |
|---|---|---|---|
| `NoNewPrivileges=yes` | impide ganar privilegios con setuid/file capabilities | Alta: el agente no usa setuid | Bajo |
| `UMask=0077` | archivos creados sin permisos para otros | Alta | Bajo; puede sorprender si se esperaban 0644 en archivos gestionados |
| `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6` | solo familias de red necesarias | Media: `systeminformation` puede usar netlink en algunas versiones | Medio; validar en VM |
| `PrivateDevices=yes` | oculta dispositivos crudos | Media: `systeminformation` y `ps` no los necesitan | Bajo |
| `ProtectKernelTunables=yes` | `/proc/sys` y `/sys` de solo lectura | Media: `systeminformation` lee `/sys` | Bajo si solo lectura |
| `ProtectKernelModules=yes` | impide cargar módulos | Alta | Bajo |
| `ProtectControlGroups=yes` | `/sys/fs/cgroup` de solo lectura | Alta | Bajo |
| `ProtectClock=yes` | impide cambiar el reloj | Alta | Bajo |
| `ProtectHostname=yes` | impide cambiar el hostname | Alta | Bajo |
| `ProtectSystem=strict` | todo el sistema de solo lectura | **Baja**: rompe FILE_* y UPDATE_AGENT | **No aplicar** salvo con `ReadWritePaths` amplios, que lo harían inútil |
| `ProtectHome=yes` | oculta `/home`, `/root`, `/run/user` | **Baja**: rompe la administración de archivos | **No aplicar** |
| `PrivateTmp=yes` | `/tmp` aislado | **Baja**: el agente gestiona rutas arbitrarias, incluido `/tmp` | **No aplicar** |
| `CapabilityBoundingSet=...` | limita capacidades | **Baja**: root necesita `DAC_OVERRIDE`, `DAC_READ_SEARCH`, `KILL`, `SYS_BOOT`, `SYS_ADMIN` (systemctl) | **No aplicar** una lista corta sin validar cada comando |
| `SystemCallFilter=@system-service` | limita llamadas | **Baja**: `spawn` de binarios arbitrarios y `systemctl` usan llamadas variadas | **No aplicar** sin una campaña dedicada |

Resultado esperado de A: se conserva el 100 % de la funcionalidad y se bloquean vectores
laterales (setuid, módulos, reloj, hostname, dispositivos crudos). No reduce el poder de
un atacante que ya controla el proceso, pero sí reduce la superficie de escalada local.

### Opción B — Usuario dedicado `serverhub` (sin root)

`--user serverhub` ya existe. Efectos:

- Funcionan: `PING`, `LIST_*`, `GET_*` de lectura, `CLASSIFY_PROCESS`, `DECOMMISSION`,
  y las operaciones de archivos dentro de rutas cedidas al usuario.
- Dejan de funcionar: `START/STOP/RESTART_SERVICE`, `KILL_PROCESS` de otros usuarios,
  `REBOOT_SERVER`, `UPDATE_AGENT`, y cualquier archivo fuera de las rutas cedidas.
- `systemctl` puede habilitarse con polkit, pero una regla que permita
  `manage-units` a ese usuario equivale a root en la práctica (puede crear o modificar
  unidades). No se considera una reducción real.
- La actualización automática requiere que `/opt/serverhub-agent` sea escribible por el
  usuario, lo que permite a ese usuario modificar el propio agente. Es un intercambio
  de riesgo, no una mejora.

Veredicto: **solo válido para despliegues de monitorización**. Debe documentarse como
modo restringido, no como opción por defecto.

### Opción C — Separar agente y helper privilegiado

Un proceso sin privilegios atiende la API y otro, con root, expone por socket Unix un
conjunto cerrado de operaciones (start/stop/restart, kill, reboot, update). Es la solución
correcta a largo plazo, pero implica:

- nuevo binario/rol, protocolo local, autenticación del socket y empaquetado;
- cambios en `install.sh`, systemd (dos unidades o `ExecStart` con helper), actualización
  y pruebas E2E;
- migración de los 12 comandos privilegiados y de las rutas de archivos.

Es un proyecto propio, no un endurecimiento. Queda fuera de este plan porque el requisito
es no añadir funcionalidades ni módulos nuevos.

### Opción D — No cambiar nada y solo documentar

Válida si se acepta explícitamente el modelo de amenaza actual. El Bloque 1 ya cubre el
hallazgo P1 de rutas. No añade defensa contra compromiso del backend.

## 5. Decisión aplicada

La Opción A queda como estrategia oficial del proyecto:

1. **Mantener la ejecución como `root`**. ServerHub administra infraestructura existente y
   futura (servicios, despliegues, Docker, bases de datos, archivos y sistema operativo),
   por lo que necesita capacidades administrativas completas. El foco es reducir la
   superficie de ataque y corregir vulnerabilidades, no recortar funciones.
2. **Aplicar endurecimiento con directivas seguras de systemd**.
3. **No migrar a usuario dedicado** como comportamiento por defecto.
4. **No implementar un helper privilegiado** en esta fase.
5. **Dejar usuario dedicado o helper root** para una refactorización mayor futura.

Directivas aplicadas en `serverhub-agent.service`:

| Directiva | Motivo |
|---|---|
| `NoNewPrivileges=yes` | impide ganar privilegios con setuid o file capabilities |
| `ProtectKernelTunables=yes` | `/proc/sys` y `/sys` de solo lectura |
| `ProtectKernelModules=yes` | impide cargar o descargar módulos |
| `ProtectControlGroups=yes` | `/sys/fs/cgroup` de solo lectura |
| `ProtectClock=yes` | impide cambiar el reloj del sistema |
| `ProtectHostname=yes` | impide cambiar el hostname |
| `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK` | solo familias necesarias; incluye netlink para `getifaddrs` |
| `UMask=0022` | permisos de archivo típicos y explícitos |

`PrivateDevices` se descartó: el gestor de archivos debe poder listar `/dev` y
`systeminformation` usa `dmidecode` y `lsblk`, que dependen de dispositivos reales.
`RestrictNamespaces` también se descartó para no cerrar la puerta a Docker en el futuro.
`UMask=0077` queda como opción para instalaciones donde los archivos subidos no necesiten
lectura de grupo u otros.

## 6. Validación

Validación estática ejecutada:

- `npm test` del agente: **81 pruebas, 78 pass, 3 skip, 0 fail**.
- `linux-install.test.js` incluye una prueba nueva que exige las ocho directivas y prohíbe
  `ProtectSystem=strict`, `ProtectHome=yes` y `PrivateTmp=yes`.

Validación en runtime pendiente (requiere la VM Ubuntu `ServerHub-Test`, no disponible en
este entorno):

1. Copiar la unidad y ejecutar `systemctl daemon-reload`.
2. `systemctl restart serverhub-agent` y comprobar `systemctl status` sin errores.
3. Ejecutar los 26 comandos, en especial `LIST_SERVICES`, `GET_SERVICE_DETAILS`,
   `FILE_BROWSER`, `SEARCH_FILES`, `DOWNLOAD_STREAM`, `UPLOAD_STREAM`,
   `GET_TECHNOLOGY_DISCOVERY`, `START_SERVICE`, `STOP_SERVICE`, `RESTART_SERVICE`,
   `KILL_PROCESS`, `REBOOT_SERVER` y `UPDATE_AGENT`.
4. Confirmar con `systemctl show serverhub-agent` que las directivas están activas.
5. Si algo falla, revertir la unidad al contenido anterior y anotar la directiva culpable.

Criterio de aceptación: los 26 comandos se comportan igual que antes.

## 7. Archivos modificados

- `serverhub-agent/systemd/serverhub-agent.service`: directivas de endurecimiento y
  comentario de justificación arquitectónica.
- `serverhub-agent/tests/linux-install.test.js`: aserciones de las directivas.
- `DOCUMENTACION.md`: modelo de privilegios, modo restringido y justificación.
- `test-evidence/2026-11-14/bloque-6-privilegios.md`: este informe.

`install.sh` no se modificó: sigue fijando `SERVICE_USER="root"` y avisando si se cambia.

## 8. Riesgos

- **Falsa seguridad**: el sandbox no convierte al agente en no privilegiado. Un compromiso
  del proceso sigue teniendo capacidades de root. La documentación lo dice explícitamente.
- **Validación runtime pendiente**: `RestrictAddressFamilies` y `ProtectKernelTunables`
  deben probarse en Ubuntu antes de dar el bloque por cerrado en producción. Se incluyó
  `AF_NETLINK` para no romper `getifaddrs`, pero solo la VM lo confirma.
- **Permisos de archivos**: `UMask=0022` conserva el comportamiento típico. Si se usa
  `0077`, los archivos subidos dejarán de ser legibles por grupo u otros.
- **Funciones futuras**: no se aplicaron `RestrictNamespaces`, `PrivateDevices` ni
  `CapabilityBoundingSet`, para no bloquear Docker, la administración de `/dev` ni las
  capacidades que exige `systemctl`.

## 9. Lo que este bloque NO hace

- No cambia el usuario `root` por defecto ni el instalador.
- No introduce un helper privilegiado ni un socket nuevo.
- No modifica comandos, contratos HTTP ni el código del agente.
- No publica la versión 1.0.2.
