# Plan de pruebas: PostgreSQL gestionado

## Objetivo

Validar la primera entrega de PostgreSQL gestionado antes de considerarla
lista para VPS de clientes. El alcance es PostgreSQL 16/17 en Linux, en
contenedor Docker, conectado a aplicaciones no-Compose del mismo VPS. No se
prueban todavía conexiones entre VPS, acceso desde clientes externos,
instalación nativa ni backups programados.

## Reglas de seguridad

- Usar una base de datos de staging y VPS desechables o expresamente
  autorizados; no ejecutar restauraciones ni eliminaciones en producción.
- Antes de aplicar la migración o iniciar pruebas destructivas, confirmar
  destino, propietario, respaldo reciente y ventana de prueba.
- No guardar contraseñas, cadenas de conexión, tokens ni claves privadas en
  el informe de resultados.
- Detener la prueba si el VPS contiene datos que no se puedan perder, si
  Docker no está operativo o si el agente no coincide con la versión esperada.

## Pruebas automatizadas

Ejecutar desde cada directorio:

| Componente | Comando | Resultado requerido |
| --- | --- | --- |
| Backend DB | `node --test tests/unit/services/database.service.test.js` en `backend` | Todas pasan |
| Agente DB | `node --test tests/database.service.test.js` en `serverhub-agent` | Todas pasan |
| Suite del agente | `npm test` en `serverhub-agent` | Cero fallos |
| Frontend | `npm run lint` y `npm run build` en `frontend` | Ambos pasan |
| Sintaxis | `node --check` de los módulos DB nuevos/modificados | Cero errores |
| Diff | `git diff --check` | Sin errores de whitespace |

La suite completa del backend puede fallar si la base de pruebas no tiene el
esquema que requieren tests preexistentes. En ese caso registrar los fallos y
separarlos de los tests unitarios específicos de PostgreSQL.

## Preparación previa a la prueba real

1. Disponer de una base de datos backend de staging y aplicar
   `backend/migrations/20261219_phase6_managed_postgresql.sql` únicamente allí.
2. Verificar que existen las tablas `managed_databases`,
   `managed_database_backups` y `managed_database_app_access`.
3. Generar e instalar el paquete firmado del agente 1.2.0 usando la clave
   privada que mantiene el propietario del proyecto. No compartir ni copiar
   esa clave al VPS, al agente de pruebas ni al informe.
4. Confirmar que el agente reporta 1.2.0 o posterior, está online y ejecuta
   Docker; preparar espacio libre suficiente para imagen, datos y backups.
5. Elegir un VPS Ubuntu y otro Fedora de pruebas. Registrar versión del SO,
   RAM, disco, estado de SELinux, versión del agente y versión de Docker.

No iniciar esta etapa si no están disponibles los VPS autorizados, la clave
de firma mantenida por el propietario o el backend de staging.

## Matriz de pruebas end-to-end

Ejecutar en cada VPS y guardar el resultado sin secretos:

| ID | Prueba | Criterio de aceptación |
| --- | --- | --- |
| E1 | Crear PostgreSQL 16 y 17 (una instancia a la vez) | Estado `RUNNING`, healthcheck saludable y ninguna publicación de puerto del host |
| E2 | Inspeccionar aislamiento y recursos Docker | Red marcada `internal`, volumen persistente, límite de memoria y reinicio automático configurados |
| E3 | Verificar manejo de secretos | Contraseña no aparece en logs/resultados; archivo del host con permisos restrictivos y montaje de solo lectura |
| E4 | Crear una app no-Compose en el mismo VPS y conectarla | La red se asocia, la URL reservada se inyecta cifrada en el siguiente deploy y la app completa una consulta de prueba |
| E5 | Reiniciar el contenedor y luego reiniciar el VPS | PostgreSQL vuelve a `RUNNING` y conserva los datos de prueba |
| E6 | Crear y descargar un backup | Backup queda `COMPLETED`, existe localmente y la descarga coincide en tamaño/hash |
| E7 | Modificar datos y restaurar el backup | Los datos vuelven al estado respaldado y el backup de seguridad previo queda registrado |
| E8 | Desconectar la app y eliminar la instancia | No quedan asociación ni recursos administrados; confirmar explícitamente la eliminación de los datos |
| E9 | Comprobar exposición desde otra máquina autorizada | Puerto 5432 no acepta conexiones por la interfaz pública |
| E10 | Repetir en Fedora con SELinux `Enforcing` | Contenedor, volumen y secreto funcionan con etiquetado SELinux sin deshabilitar la política |
| E11 | Validar errores seguros | Compose rechazado; instancias ajenas o sin sesión administrativa rechazadas; versión no admitida no crea recursos |

La eliminación se hace solo al final de la prueba, una vez guardados los
resultados. E9 debe probar únicamente el VPS propio designado; no escanear
rangos ni direcciones ajenas.

## Evidencia a registrar

Por cada distribución: fecha, identificador interno del VPS de prueba, SO,
agente, Docker, estado SELinux, IDs de instancia/comandos/backups, resultado
por E1–E11 y observaciones. Capturar únicamente salidas saneadas; nunca
contraseñas, URL de conexión, tokens ni claves.

## Cierre

La entrega se considera validada cuando pasan las pruebas automatizadas y
E1–E11 en Ubuntu y Fedora, se conserva evidencia saneada, y el despliegue de
aplicaciones existente no se degrada. Hasta entonces, registrar la función
como implementada pero pendiente de validación real.
