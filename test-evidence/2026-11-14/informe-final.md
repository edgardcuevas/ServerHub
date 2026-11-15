# Informe final - Pruebas completas ServerHub (2026-11-14)

## Resultado global
- Fases ejecutadas: 0-7, 9 (parcial), 10.
- Casos ejecutados: ~150 (unit/integracion/E2E backend previos) + 25 F7 + 3 F9-03 + F6 16.
- Fallos finales: 0 en las suites automatizadas de F6/F7/F9-03.
- No se publico la version 1.0.2 del agente (requisito respetado).

## Hallazgos principales
- H-01 (P2): `servers.status` nunca pasa a `online`; el frontend usa `connectionStatus`.
- H-03 (P2): `Invoke-WebRequest` reutiliza cabeceras de sesion y da falsos 200; validar CSRF/admin con `curl`.
- H-04 (P2): `node-cron missed execution` y JSON mal formado devuelve HTML con stack trace.
- H-05 (P2): `POST /api/registration-keys` devuelve 500 si el servidor ya tiene agente.
- H-06 (P1): refresh preventivo de token + heartbeat en vuelo con token viejo -> 401 -> `decommissionAgent()`.
- H-07 (P3): `test` de canal email sin SMTP devuelve 500 con mensaje claro (condicion de configuracion).
- H-08 (P3): borrar canal elimina su historial de outbox por `ON DELETE CASCADE`.
- R-01 (P1): path traversal en archivos: `/home/edgard/../../etc/passwd` descarga `/etc/passwd` (sin confinamiento).
- H-09 (P1): no existe comando `DECOMMISSION` desde backend; el agente solo se da de baja por 401 de token invalido (confirmado en F7-17).

## No ejecutados / bloqueados
- F8-02, F8-09: UI manual no automatizada (sin navegador en el arnes).
- F9-02: requiere privilegios de administrador para detener PostgreSQL (no disponible).
- F9-06: no se midio carga alta del host (sin herramienta de carga).

## Restauracion (F10)
- Umbrales servidor 25: 90/90/90.
- Hash admin servidor 25: restaurado al original del backup `serverhub_pre_e2e.dump`.
- Alertas de prueba del servidor 25 eliminadas (23 filas).
- Canales de notificacion: 0. Unidad dummy y carpeta e2e-f7 eliminadas.
- Servidor desechable F7-17 eliminado.

## Evidencias
- `test-evidence/2026-11-14/06-notifications/fase6-salida.txt`
- `test-evidence/2026-11-14/07-operations/fase7-salida.txt`
- `test-evidence/2026-11-14/07-operations/fase7-reboot-salida.txt`
- `test-evidence/2026-11-14/07-operations/fase7-orphan-salida.txt`
- `test-evidence/2026-11-14/07-operations/fase9-network-salida.txt`

## Cierre
- VM y backend se apagan en F10-07.