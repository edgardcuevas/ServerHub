# Plan de Remediación — ServerHub

> **Este archivo es la fuente de verdad del trabajo.** Cualquier agente que lo lea debe poder
> continuar el trabajo sin contexto previo. Actualiza las casillas y el registro al final.

---

## 1. Contexto del proyecto

ServerHub centraliza registro, monitoreo y administración remota de servidores.

| Componente | Stack | Ubicación |
|---|---|---|
| Frontend | React 19, Vite 8, React Router 7 | `frontend/` |
| Backend | Node.js CommonJS, Express 5, PostgreSQL (`pg`) | `backend/` |
| Agente | Node.js, Axios, systeminformation | `serverhub-agent/` |

** communicated por HTTP REST con polling.** No hay WebSocket ni SSE.

### Estado actual (auditoría 2026-10-17)

| Categoría | Nota |
|---|---|
| Seguridad | 6/10 |
| Escalabilidad | 4/10 |
| Funcionalidad | 7/10 |
| Calidad / mantenibilidad | 5.5/10 |
| Desplegabilidad | 3/10 |
| **Global** | **6/10** |

### Fortalezas a preservar (NO romper)

- El módulo de **sesiones administrativas** (`backend/src/services/admin-session.service.js`) es
  trabajo de seguridad de nivel profesional: tokens con HMAC+pepper, una sesión activa por
  usuario+servidor garantizada por `UNIQUE`, transacciones, auditoría atómica, límite absoluto
  de 2h. **Tiene ~14.000 líneas de tests.** Cualquier cambio aquí es de alto riesgo.
- Anti-inyección de comandos correctamente implementado en el agente:
  `spawn(shell:false)` con allowlist, `execFile` con arrays de argumentos, validación de
  nombres de servicio por regex.
- Todo el SQL está parametrizado (`$1`).
- Rate limiting bien construido (patrón a replicar en Fase 0).

---

## 2. Regla de completitud

> **Una tarea se marca `[x]` SOLO si cumple los CUATRO criterios:**

1. **Pasa las pruebas** — se ejecutó el comando de verificación indicado y salió en verde.
2. **El funcionamiento está validado, no solo los tests** — ver la sección 2.2. Es el
   criterio que más se ha，很快 se cumple por costumbre y por eso está separado del 1.
3. **No rompe nada de lo ya existente** — el baseline de la sección 3 sigue igual o mejor.
4. **Queda documentado de forma breve y clara** — ver la sección 2.1. Breve es un requisito,
   no un matiz: un comentario que nadie lee por largo no documenta nada.

Si solo cumple 1, **no se marca**. Se anota el bloqueo en la tarea.

### Por qué los tests no son suficiente

La tarea **0.8** es el ejemplo. Entregó 208 tests de integración **en verde** y una
funcionalidad **rotada**: era imposible abrir una sesión administrativa, así que no funcionaban
los servicios, los procesos, los archivos ni el reinicio. El corazón del producto, fuera de
servicio, con la suite al 100%.

La causa fue concreta: todos los tests usaban `abc` como identificador, que falla por el motivo
correcto y por el equivocado a la vez. Nadie probó un identificador **válido** en una ruta de
más de un segmento.

Los tests verifican **lo que se te ocurre comprobar**. El usuario recorre un camino distinto.

### 2.2 · Qué es "validar el funcionamiento"

**No cuenta como validación:**

- ❌ Que los tests passen. Son el criterio 1, y son necesarios pero no suficientes.
- ❌ Releer el código y ver que "parece correcto".
- ❌ Un test nuevo que cubre justo el caso que acabas de escribir.

**Sí cuenta:**

- ✅ **Ejecutar el camino real y ver que funciona.** Con la aplicación montada de verdad
  (`backend/scripts/e2e-validacion.js`), o levantándola y usándola.
- ✅ **Comprobar que el camino sigue entero**, no solo lo nuevo: si tocaste el login, que un
  usuario pueda registrarse, entrar y usar el producto de principio a fin.
- ✅ **Mirar el resultado, no el código.** Status, cuerpo de la respuesta, efecto en la base.

**Obligación por tipo de tarea:**

| La tarea cambia… | Validación mínima |
|---|---|
| Una ruta o su respuesta | Llamarla de verdad y ver status y cuerpo |
| Autenticación o permisos | Recorrido completo con **dos** usuarios: el legítimo y un intruso |
| La lógica de un servicio | Su camino de extremo a extremo, no la función aislada |
| Un SQL o un índice | La consulta real contra la base, y su `EXPLAIN` si cambia el plan |
| El agente | Un ciclo real: el agente pide, recibe y responde |
| Ficheros o rutas de código | Comprobar que el arranque sigue funcionando |

**Al cerrar una tarea, añadir al registro de la sección 8 qué se validó**, no solo qué tests
pasaron. Si no se puede explicar en una frase cómo se comprobó que funciona, **no está
validada**.

### 2.1 · Qué significa "documentado de forma breve y clara"

Documentar **no** es escribir mucho. Es escribir lo justo para que otra persona entienda
por qué, en poco tiempo.

**Reglas:**

1. **Explica el porqué, nunca el qué.** El código ya dice lo que hace. Si un comentario
 1. **Explica el porqué, nunca el qué.** El código ya dice lo que hace. Un comentario
    que solo explica el código es redundante.
   escribiendo un documento: ese va a `DOCUMENTACION.md`.
3. **No repitas** lo que ya está dicho en otro sitio: ni en la documentación, ni en otro
   comentario, ni en el nombre de la función.
4. **Lenguaje llano.** Frases cortas. Sin jerga que solo entienda quien escribió el código.
5. **Objetivo medible: ≤ 20% de líneas de comentario** sobre el total del fichero.

**Correcto:**

```js
/**
 * bcrypt está diseñado para tardar ~100 ms. Si el correo no
 * existiera y devolviéramos el error aquí, esa petición sería
 * mediblemente más rápida y delataría qué correos hay
 * registrados. Por eso el caso "no existe" compara contra un
 * hash descartable y hace el mismo trabajo.
 */
```

**Incorrecto** (esto es lo que había, y sobra en su mayor parte):

```js
/**
 * Hash bcrypt de un valor que nadie posee.
 *
 * Existe para que login ejecute SIEMPRE un bcrypt.compare, incluso
 * cuando el correo no existe en la base. Ver la explicación en la
 * función login.
 *
 * - No es la contraseña de ningún usuario.
 * - Su texto plano nunca se compara en ningún sitio: su único uso
 *   es la llamada a bcrypt.compare, que devuelve false porque nadie
 *   presenta ese valor como contraseña.
 * - Cuesta lo mismo que una contraseña real, porque lleva el mismo
 *   factor de coste 12 que ya usa createServer para las contraseñas
 *   administrativas.
 *
 * Es un valor fijo y público, no un secreto. Quien lo lea no obtiene
 * nada: no descifra contraseñas, solo hace que el servidor gaste el
 * mismo tiempo en los dos caminos.
 */
```

**Dónde va cada cosa:**

| Tipo de información | Dónde |
|---|---|
| Por qué el código es así | Comentario, ≤ 6 líneas |
| Qué hace una función y sus parámetros | `DOCUMENTACION.md` |
| Configuración y despliegue | `DOCUMENTACION.md`, `README.md` |
| Detalle de una decisión histórica o de un ataque concreto | `DOCUMENTACION.md` |

### 2.2 · Cómo se comprueba

`npm run lint:comments` (desde `backend/`) mide la longitud de cada bloque de comentario y falla si alguno pasa de 12 líneas. El porcentaje total se muestra pero solo avisa, y solo en ficheros de más de 100 líneas de código: en ficheros cortos el formato del proyecto (un argumento por línea) infla el porcentaje hasta niveles que no significan nada.

La herramienta es `backend/scripts/check-comments.js`. Solo revisa los ficheros **modificados según git**, y tiene una lista `EXENTOS` con el código anterior a la regla que aún no se ha limpiado (`admin-session.service.js`, `agent.service.js` y los rate limiters originales). Esa lista es deuda pendiente, y la idea de ir reduciéndola.

**Por qué se revisó la regla:** la primera versión solo decía "documentado de forma sencilla" y el resultado fueron bloques de hasta 25 líneas. Documentar no es escribir mucho. Ahora la regla es medible y la herramienta existe para que no dependa de que alguien la recuerde.

---

## 3. Protocolo de verificación

### 3.1 Validaciones funcionales

Tres niveles. Los tests son el primero; los otros dos son los que de verdad comprueban que el
producto funciona.

| Nivel | Comando | Qué comprueba |
|---|---|---|
| Unit + integración | `npm run test:unit`, `npm run test:integration` | Que las piezas hacen lo que dicen |
| **E2E backend** | `cd backend && npm run test:e2e` | Que la API montada responde al ciclo de un usuario |
| **E2E agente** | `cd serverhub-agent && npm run test:e2e` | Que el **agente real** recibe y ejecuta órdenes de verdad |

Las dos validaciones E2E necesitan la base de pruebas (`DATABASE_URL_TEST`).

**Antes de cerrar cualquier tarea que cambie el comportamiento en ejecución, hay que pasar las
tres.** Ver la regla 2.2.

### 3.2 Baseline — capturar ANTES de tocar nada

```bash
# Backend (tests unitarios — 44 tests, deben seguir en 44 pass / 0 fail)
cd backend && npm run test:unit

# Frontend (lint — actualmente FALLA con 7 errores, ver sección 3.3)
cd frontend && npm run lint

# Integración — requiere PostgreSQL y DATABASE_URL_TEST
cd backend && npm run test:integration

# Build del frontend
cd frontend && npm run build
```

Anota los resultados en la tabla de la sección 3.4 antes de empezar la Fase 0.

### 3.3 Qué debe seguir verde en TODO momento

| Suite | Comando | Estado esperado durante todo el plan |
|---|---|---|
| Backend unit | `npm run test:unit` | **44 pass / 0 fail** (verde) |
| Backend integ. | `npm run test:integration` | pass (verde) — requiere BD de pruebas |
| Frontend build | `npm run build` | verde |
| Frontend lint | `npm run lint` | 0 errores / 0 warnings (desde 6.1) |

### 3.4 Baseline de lint (rompe hoy, se arregla en Fase 6)

**7 errores + 1 warning.** Reparto exacto:

| Archivo | Línea | Regla |
|---|---|---|
| `components/dashboard/Alerts.jsx` | 62:5 | `react-hooks/set-state-in-effect` |
| `components/dashboard/StatCard.jsx` | 1:17 | `react-refresh/only-export-components` |
| `components/servers/FileManager.jsx` | 155:7 | `react-hooks/set-state-in-effect` |
| `components/servers/ProcessDetailsModal.jsx` | 74:5 | `Cannot access variable before it is declared` |
| `components/servers/ServiceManager.jsx` | 61:5 | `react-hooks/set-state-in-effect` |
| `components/ui/Toast.jsx` | 33:17 | `react-refresh/only-export-components` |
| `pages/Servers.jsx` | 46:5 | `react-hooks/set-state-in-effect` |
| `components/dashboard/Alerts.jsx` | 67:5 | ⚠️ *warning:* `Unused eslint-disable directive` |

**Regla:** hasta la Fase 6, `npm run lint` debe seguir fallando con **exactamente estos
7 errores + 1 warning**. Ni uno más.

### 3.5 Registro de baseline — CAPTURADO

| Suite | Fecha | Resultado | Estado |
|---|---|---|---|
| Backend unit | 2026-10-17 | **44 pass / 0 fail** | 🟢 verde |
| Backend integ. | 2026-10-17 | **163 pass / 0 fail** | 🟢 verde (BD de pruebas disponible) |
| Frontend build | 2026-10-17 | ✅ compilado en 1.71s | 🟢 verde |
| Frontend lint | 2026-10-17 | 7 errors, 1 warning | 🔴 roto (ver 3.4) |

**Total: 207 tests que deben seguir verdes en todo momento.**

> La base de datos de pruebas **sí está disponible** (`DATABASE_URL_TEST` en `backend/.env`),
> así que los tests de integración se ejecutan de verdad y son parte del criterio 1.

**Estado actual tras la Fase 5** (2026-10-19):

| Nivel | Antes | Ahora |
|---|---|---|
| Backend unit | 44 | **110** |
| Backend integ. | 163 | **282** |
| Agente | *no existía* | **25 pass** (+2 omitidos en Windows) |
| **E2E backend** | *no existía* | **81 comprobaciones** |
| **E2E agente** | *no existía* | **12 comprobaciones** |
| Frontend build | ✅ | ✅ |
| Frontend lint | 7 errores | 7 errores (baseline intacto) |

**417 tests + 93 comprobaciones E2E.** El flujo de cookies del frontend se validó además en un
Chrome real: login, recarga, expiración de `sh_at` con refresh automático, logout y bloqueo de
`/dashboard` sin sesión. La E2E del agente se ejecutó también con `AGENT_AUTH_MODE=strict`.

**Estado tras 6.1** (2026-10-21): frontend **lint 0 errores / 0 warnings** y build ✅. La UI se
recorrió en Chrome headless: login, dashboard con alertas y métricas, alta de servidor, panel
administrativo, pestañas de servicios y archivos, y toast de cierre de sesión.

---

## 4. Leyenda de impacto

| Marca | Significado |
|---|---|
| 🟢 **SIN BREAKING** | Se despliega solo, sin coordinar nada |
| 🟡 **BREAKING COORDINADO** | Backend y frontend deben salir juntos |
| 🔴 **BREAKING AGENTE** | Backend y agente deben salir juntos |

---

## 5. Decisiones ya tomadas

| Decisión | Elección | Consecuencia |
|---|---|---|
| Almacenamiento del JWT | Cookie httpOnly + refresh rotativo | Fase 2 es el cambio más grande |
| Esquema SQL | **Solo índices**, no tocar el esquema existente | Fase 1 es puro `CREATE INDEX IF NOT EXISTS` |
| Escalado horizontal | Sin Redis ahora, estado intercambiable | Fase 4 abstrae las interfaces |
| Tabla `refresh_tokens` | **Aprobada por el usuario** | Se crea en Fase 2 (no toca tablas existentes) |

---

## 6. Orden de despliegue

```
Fase 0  🟢  deploy normal
Fase 1  🟢  deploy normal (SQL reversible con DROP INDEX)
Fase 4  🟢  deploy normal
Fase 5  🟢  deploy normal
Fase 6  🟢  deploy normal
───────────────────────── ventana de breaking ─────────────────────────
Fase 2  🟡  backend + frontend simultáneos
Fase 3  🔴  backend + agente simultáneos (con flag de rollout gradual)
```

**Fase 3 tiene dos sub-ventanas** para evitar downtime:
1. Backend con `AGENT_AUTH_MODE=legacy` (acepta firma antigua **y** nueva)
2. Migrar agentes uno a uno
3. Activar `AGENT_AUTH_MODE=strict`

---

## 7. Fases

### FASE 0 — Quick wins 🟢 · ~1 día

> Sin cambios de contrato. Objetivo: cerrar los agujeros críticos más baratos.

- [x] **0.1 · Rate limit en login y registro**
  - **Archivos:** nuevo `backend/src/middlewares/auth-rate-limit.middleware.js`,
    `backend/src/routes/auth.routes.js:14-15`
  - **Qué:** crear `createAuthRateLimit()` replicando el patrón de
    `admin-session-rate-limit.middleware.js` (usar `express-rate-limit` + `ipKeyGenerator`).
    10 intentos / 15 min por IP. Aplicar a `/login` y `/register`.
  - **Ojo:** NO confundirse con `register-rate-limit.middleware.js`, que es el registro de
    **agentes**, no de usuarios. Nombres distintos.
  - **Verificar:** tests unitarios del nuevo middleware; `npm run test:unit` verde.

- [x] **0.2 · Eliminar enumeración de usuarios**
  - **Archivo:** `backend/src/services/auth.service.js:24` y `:63`
  - **Qué:** login falla siempre con `"Credenciales inválidas"`, nunca `"El correo ya está
    registrado"` ni por separado. Mantener el mensaje de registro solo si es necesario, o
    unificarlo también.
  - **Verificar:** test que comprueba que un correo inexistente y uno existente con
    contraseña mala devuelven el **mismo** mensaje y el **mismo** status.
  - **Hallazgo real:** el mensaje de login ya era uniforme. El defecto era un **canal de
    temporización**: `login` lanzaba el error en `auth.service.js:63` *antes* de llamar a
    `bcrypt.compare`, así que un correo inexistente respondía mucho más rápido. Medido al
    revertir la corrección: **0,8 ms frente a 226,2 ms (280×)**. Eso permite enumerar
    correos aunque el mensaje sea idéntico.
  - **Corrección:** `TIMING_EQUALIZER_HASH`, un hash bcrypt de coste 12 de un valor que
    nadie posee, contra el que se compara cuando el usuario no existe. No es un secreto y
    no descifra nada: solo hace que los dos caminos gasten lo mismo.
  - **Decisión consciente:** el mensaje de *registro* se conserva, porque el frontend lo
    muestra al usuario y ServerHub no envía correos. **Riesgo residual anotado.**

- [x] **0.3 · Añadir `helmet`**
  - **Archivo:** `backend/src/app.js` (antes de los `app.use` de rutas)
  - **Qué:** `app.use(helmet())`. Añadir dependencia a `backend/package.json`.
  - **Ojo:** helmet fija cabeceras de seguridad. Verificar que **no** rompe la descarga de
    archivos en `transfer.controller.js` (usa `Content-Disposition`).
  - **Verificar:** `curl -I` una ruta de API muestra las cabeceras; descarga de archivo
    sigue funcionando con nombre correcto.
  - **Nota de implementación:** `helmet@8.3.0`. Se desactivan **fuera de producción** dos
    cabeceras irreversibles: HSTS (el navegador lo recuerda aunque el servidor deje de
    mandarlo; si se activase por error en un dominio real de pruebas, lo deja inservible) y
    `upgrade-insecure-requests` de la CSP (rompe el frontend por `http` en local). El resto
    de cabeceras se mandan siempre, y hay un test que lo verifica.

- [x] **0.4 · Borrar el endpoint mock público**
  - **Archivos:** `backend/src/controllers/server.controller.js:21-30` (`getServerInfo`),
    `backend/src/routes/server.routes.js:62`, y su export en `module.exports` (línea ~816)
  - **Qué:** `GET /api/server/info` devuelve datos falsos hardcodeados (`"Mi VPS"`,
    `"Ubuntu 24.04"`) y **no requiere autenticación**. Es un leftover. Se elimina completo.
  - **Verificar:** `GET /api/server/info` responde 404; grep confirma que no queda ninguna
    referencia a `getServerInfo`.
  - **Nota:** no responde 404 sino 401. Al borrar la ruta, la captura `get("/:id")` con id
    `"info"`, que exige JWT. Es mejor que 404: los datos inventados ya no son públicos.
    Autenticado responde 500 por el defecto de la tarea **0.8**.

- [x] **0.5 · Borrar los 9 archivos vacíos**
  - **Archivos:** `backend/src/controllers/files.controller.js`,
    `backend/src/middlewares/validate.middleware.js`, `backend/src/models/servidor.model.js`,
    `backend/src/routes/files.routes.js`, `backend/src/services/docker.service.js`,
    `backend/src/services/monitor.service.js`, `backend/src/services/upload.service.js`,
    `backend/src/utils/helpers.js`, `backend/src/utils/logger.js`
  - **Qué:** grep primero para confirmar que nadie los `require`. Borrar.
  - **Ojo:** `utils/logger.js` se **borra vacío** en esta fase, pero la Fase 6 crea un
    logger real. No dejar un require roto en el interim.
  - **Verificar:** grep sin resultados; `npm start` arranca sin `MODULE_NOT_FOUND`.
  - **Nota:** el `utils/logger` del agente es **otro fichero** (`serverhub-agent/src/utils/logger.js`,
    89 líneas), no se toca. `docker.service` solo aparecía como *nombre de servicio* en una
    cadena de `technology.service.js`, no como `require`.

- [x] **0.10 · Validación funcional de extremo a extremo** ✅
  - **Archivo nuevo:** `backend/scripts/e2e-validacion.js`, script `npm run test:e2e`
  - **Qué:** recorre el ciclo completo con la app montada de verdad: registro → login →
    servidor → sesión administrativa → clave de registro → alta del agente → heartbeat →
    métricas → orden remota → resultado → aislamiento entre usuarios → validación de
    parámetros → rate limiting → dashboard.
  - **Por qué:** los tests unitarios y de integración comprueban piezas. Este comprueba que
    **las piezas siguen hablando**. En concreto la consulta de `getPendingCommands` se
    reescribió entera, y eso necesitaba el ciclo real, no solo la función.
  - **Resultado:** 43/43 comprobaciones correctas.
  - **Encontró un bug que ningún test había visto:** el matcher de la 0.8 (ver arriba). Con
    el backend entero en pie era imposible abrir una sesión administrativa. Sin esta
    validación, ese bug habría llegado a producción.

- [x] **0.11 · Validación funcional del agente real** ✅
  - **Archivo nuevo:** `serverhub-agent/scripts/e2e-agente.js`, script `npm run test:e2e`
  - **Qué:** ejecuta el AGENTE DE VERDAD contra el backend real: se da de alta con su
    código real, arranca su bucle de polling, recibe una orden, la ejecuta y reporta el
    resultado. 10/10 comprobaciones.
  - **Por qué:** los tests del agente eran estructurales (el intervalo es correcto, la
    función muerta no volvió). Eso no dice si el agente funciona. Este sí lo demuestra, y
    detecta el tipo de bug que un test de unidad no ve: la firma HMAC mal montada, el
    payload que no cuadra, la ruta equivocada.
  - **Auditoría aplicada a las tareas ya cerradas:** faltaban las validaciones de 0.3
    (cabeceras de seguridad) y 0.4 (endpoint de datos falsos). Añadidas a la E2E de
    backend como secciones [10] y [11].
  - **Resultado tras aplicar la regla 2.2:** las 9 tareas de la Fase 0 quedan validadas
    funcionalmente, no solo con tests.

- [ ] **0.9 · Long polling para recoger comandos** 🔜 *(opcional, para la Fase 3)*
  - **Por qué:** el polling de 1 segundo funciona y ya está optimizado, pero sigue siendo
    1 petición por agente por segundo aunque no haya nada que hacer. Con long polling
    (`LISTEN`/`NOTIFY` de PostgreSQL) el agente dejaría la petición abierta y el backend
    respondería **al instante** en que hubiera comando.
  - **Comparativa** con 100 agentes en reposo: 1s → 60 peticiones y 60 consultas por
    agente/min; long polling a 25s → 2,4 peticiones y ~0 consultas.
  - **A favor:** instantáneo **y** 25× más barato. Hoy es la única forma de tener las dos
    cosas a la vez.
  - **En contra:** hay que gestionar la reconexión del `LISTEN`, y contradice la decisión
    documentada de no usar SSE/WebSocket (aunque long polling es HTTP normal).
  - **Encaje:** entraría en la Fase 3, que ya toca backend y agente a la vez por el cambio
    de firma HMAC. Coordinarlo ahí no cuesta más.
  - **No urgente:** el polling de 1s ya es aceptable.
  - **Decisión (2026-10-21):** se deja sin hacer. El polling de 1 s ya está indexado y
    rinde de forma aceptable; el long polling queda como mejora futura si el número de
    agentes en reposo lo justifica.

- [x] **0.8 · Un id de servidor no numérico da 500 y filtra PostgreSQL**
  - **Bug encontrado por la validación E2E (0.10):** el primer matcher de rutas comparaba por
    posición e ignoraba los segmentos literales, así que `/api/server/31766/admin-session`
    casaba con el patrón `/:id/download` y leía `admin-session` como id. Daba 400 y era
    **imposible abrir una sesión administrativa**. Los tests unitarios no lo detectaron
    porque todos usaban un id inválido real. Corregido exigiendo que los literales coincidan
    y que la longitud del patrón sea la de la URL. **Validado con E2E + 2 tests de
    regresión nuevos.**
  - **Descubierto al hacer la tarea 0.4.** No estaba en el plan original.
  - **Archivos:** nuevo `backend/src/middlewares/validate-params.middleware.js`, y aplicado en
    `routes/server.routes.js`, `routes/admin-session.routes.js`, `routes/transfer.routes.js`
    (en `/:id/download` y `/:id/upload`), `routes/command.routes.js` (`/download/:id`).
  - **Defecto:** `GET /api/server/abc` con JWT válido respondía **500** con el error crudo
    del motor: `invalid input syntax for type integer: "abc"`. Filtraba el motor de base de
    datos y el tipo de la columna. Afectaba a **toda ruta con `:id` entero** (~34).
  - **Qué:** validar el `:id` como entero positivo (1–2147483647) antes de llegar al
    controlador. Responde `400` con mensaje fijo.
  - **Decisiones:**
    - `:transferId` es un **UUID** (`crypto.randomUUID()`), no un entero. **No** se valida
      como id; hacerlo rompería descargas y subidas de archivos.
    - Un id inválido es **400, no 404**: "abc" no es un servidor inexistente, es una
      petición mal formada. El 404 queda para un id numérico que no corresponde a nadie.
    - Mensaje **fijo** (`"Identificador no válido"`) y no "el id debe ser un número", que
      confirmaría al atacante que el formato es correcto.
  - **Detalle técnico:** el middleware va con `router.use()`, que corre **antes** de que
    Express decida la ruta, cuando `req.params` está **vacío** (`{}`). Por eso extrae el id
    de la URL en vez de leer `req.params.id`. Verificado con una sonda.
  - **Verificar:** 206 test de integración pasan. Prueba de regresión validada desactivando
    el middleware (vuelve el 500). 0 fugas en 34 rutas × 12 ids inválidos.

- [x] **0.6 · Polling de comandos — revertido a 1s y consulta optimizada**
  - **Archivo:** `serverhub-agent/src/services/command-poll.service.js`
  - **Historia:** esta tarea puso el intervalo en 10s creyendo que reducía carga. **Fue un
    error.** El usuario depende de ese bucle para navegar por carpetas: con 10s la latencia
    media pasó de ~1,25s a ~5,75s, y se pasaban los timeouts del frontend (30s, y 45s en
    el descubrimiento de tecnologías). La auditoría original exageró: 100 peticiones por
    segundo no son un problema para Express ni PostgreSQL, son desperdicio, no daño.
  - **Qué se hizo:** intervalo de vuelta a **1 segundo** (el valor original), y la carga
    se redujo **abaratando la consulta**, que es donde estaba el coste real.
  - **`backend/src/services/command.service.js` → `getPendingCommands`:** de 3 consultas
    (`BEGIN` + `SELECT ... FOR UPDATE` + `UPDATE`, más `COMMIT`, con la conexión del pool
    retenida) a **1 sola sentencia** `UPDATE ... RETURNING` con `FOR UPDATE SKIP LOCKED`.
  - **Índice nuevo:** `migrations/20261018_agent_commands_polling_index.sql` sobre
    `(agent_id, status, id)`. El preflight confirmó que **no existía ninguno** salvo el de
    la clave primaria, así que el polling hacía un *sequential scan* de la tabla entera en
    cada petición. El `id` va dentro del índice para que el `ORDER BY id` + `LIMIT` no
    tenga que ordenar nada.
  - **Documentación corregida:** `README.md` y `ARCHITECTURE.md` decían 10 segundos desde
    antes de que este plan empezara. Los documentos mentían, no el código.

- [x] **0.7 · Borrar código muerto del agente**
  - **Archivo:** `serverhub-agent/src/services/command-poll.service.js:33-149`
  - **Qué:** la función `consultarComandos()` duplica la lógica de `consultarComandosBatch()`
    y **nunca se invoca**. Borrar. Igual revisar si `getPendingCommand` /
    `getPendingCommands` del backend siguen en uso.
  - **Verificar:** grep sin referencias; el agente sigue ejecutando comandos correctamente.
  - **Decisión:** se borra la función del agente pero **se conserva la ruta del backend
    `/api/agent/commands/pending`**. Sigue siendo funcional y podría estar usándola una
    versión anterior del agente aún desplegada. Retirarla sería una ruptura sin ganancia.

---

### FASE 1 — Preflight + índices + rendimiento 🟢 · ~2 días

> Sin cambios de contrato. Solo SQL y consultas.

#### 1.0 · Preflight (OBLIGATORIO, bloqueante)

- [x] **1.0 · Script de introspección de la BD**
  - **Archivos:** nuevo `backend/scripts/db-preflight.js` (JS, no SQL suelto: un `.sql` no lo
    ejecuta el pool de `pg`) y script `npm run db:preflight`. **Solo lectura**, sin DDL.
  - **Qué:** reporta tablas existentes, índices con sus columnas, filas por tabla, y el plan
    (`EXPLAIN`) de las 8 consultas más caras.
  - **Hallazgos que cambiaron el plan** (no se habrían visto leyendo el código):
    1. Las 10 tablas existen. La base está completa.
    2. **`server_metrics` solo tenía su clave primaria.** La consultan el dashboard, el
       historial de servidor y la última métrica: 3 recorridos secuenciales.
    3. **`alerts` solo tenía su clave primaria**, y se consulta **3 veces por cada muestra
       de métricas** (cpu, ram, disco).
    4. **`idx_file_transfers_server_id` ya existía.** El índice que el plan original tenía
       grabado como candidato era redundante. Por eso el preflight es bloqueante.
    5. `agents` y `registration_keys` ya tienen sus índices únicos.

#### 1.1 · Índices

- [x] **1.1 · Crear los índices faltantes**
  - **Archivo:** nuevo `backend/migrations/20261018_performance_indexes.sql`, más
    `backend/scripts/verificar-indices.js` y el script `npm run db:verificar-indices`.
  - **Creados** (todos `IF NOT EXISTS`):
    ```sql
    idx_server_metrics_agent_created  (agent_id, created_at DESC)
    idx_alerts_server_type_resolved   (server_id, type, is_resolved)
    idx_audit_logs_created_at         (created_at DESC)
    idx_servers_user_id               (user_id)
    ```
  - **NO creado:** `idx_file_transfers_server_id`, porque **ya existía** (ver 1.0). El plan
    original lo tenía como candidato y habría sido redundante.
  - **Cómo se verificó que sirven de algo.** Un índice que existe no significa que se use:
    con tablas de 9 filas PostgreSQL elige el recorrido secuencial porque le sale más barato,
    y el índice no aparece en el plan. `verificar-indices.js` inserta **120.000 métricas,
    20.000 alertas, 400 servidores y 4.800 comandos** dentro de una transacción que después
    deshace con `ROLLBACK`, y comprueba el `EXPLAIN` de cada consulta. La base de pruebas
    queda igual.
  - **Volumen realista, no artificial.** La primera versión ponía los 2.000 comandos en un
    solo agente y los 400 servidores de un solo usuario. Con esos datos el recorrido
    secuencial acierta siempre y el test daba un falso "el índice no hace falta" sobre una
    situación que no existe. Ahora los comandos se reparten entre todos los agentes y los
    servidores entre 50 usuarios.
  - **Resultado:** las 6 consultas usan su índice. Las que lo hacen con `Index Scan` son las
    de métricas y el polling; las de alertas y servidores usan `Bitmap Index Scan`, que es
    lo adecuado al filtrar por varias columnas con poca selectividad.
  - **Un resultado que corrige mi expectativa:** la consulta de ownership
    (`WHERE id = ? AND user_id = ?`) **no** usa `idx_servers_user_id`, sino `servers_pkey`.
    Es lo correcto: la clave primaria identifica una fila exacta y es más selectiva que
    `user_id`. Mi expectativa estaba mal, no el índice.
  - **Reversible:** `DROP INDEX` de los cuatro.

#### 1.2 · Correcciones de consultas

- [x] **1.2a · Ventana temporal en el dashboard**
  - **Archivo:** `backend/src/services/dashboard.service.js`,
    `backend/scripts/db-medir-dashboard.js` (nuevo), script `npm run db:medir-dashboard`,
    `backend/tests/integration/dashboard.service.test.js` (nuevo),
    `backend/migrations/20261018_performance_indexes.sql` (índice nuevo), `DOCUMENTACION.md`
  - **Defecto:** el `AVG` se hacía sobre TODA la tabla `server_metrics`, que retiene 90 días.
    Con 100 agentes son 300.000 filas por petición, y el frontend la hace cada 20 segundos
    y por usuario.
  - **El dato además era incorrecto.** El frontend lo pinta como "CPU promedio" con umbrales
    de aviso en 60 y 85, o sea un indicador del estado actual. Sin ventana, un servidor
    apagado 89 días aparecía casi a cero.
  - **Qué:** ventana de 1 hora, parametrizada (`DASHBOARD_WINDOW_HOURS`, con valores
    raros cayendo al valor por defecto). Un valor malo haría volver al histórico entero.
  - **Medido, no estimado** (100 agentes, 300.000 métricas en 90 días):
    | | Filas leídas | I/O | Tiempo |
    |---|---|---|---|
    | Antes | 100.000 | 42.000 bloques | **~600-1200 ms** |
    | Ahora | 100 | ~3.200 bloques | **~10-20 ms** |
    | | **99,9% menos** | **13x menos** | **50-120x más rápido** |
  - **Índice nuevo necesario:** `idx_server_metrics_created_at` (solo `created_at`).
    El de `(agent_id, created_at)` **no sirve** para esta consulta: como `created_at` es la
    segunda columna, PostgreSQL no puede acotar el rango sin saber el `agent_id` y hace una
    búsqueda por cada agente (el plan mostraba "Index Searches: 301"). Con índice solo por
    `created_at` hace **1**. Medido: 411 ms → 2 ms.
  - **El índice `(agent_id, created_at)` se conserva:** el dashboard no lo usaba, pero el
    historial de métricas de un servidor y la última métrica sí.
  - **Medición con mediana de 5 ejecuciones.** Con una sola, el número no significa nada:
    la primera paga caché de disco y el planificador puede elegir otro plan. Medido así,
    la misma consulta dio 8x y 130x en dos ejecuciones seguidas.
  - **La métrica es "filas leídas" y "bloques", no "filas del nodo raíz".** El nodo raíz de
    un agregado siempre devuelve 1, y hacía creer que ambas consultas leían lo mismo.
- [x] **1.2b · `checkOfflineAgents` en una sola consulta**
  - **Archivo:** `backend/src/services/alert.service.js:110-139`
  - **Problema:** itera **todos** los agentes y hace 1-2 queries secuenciales cada uno,
    cada 5 minutos. Con 500 agentes son ~750 queries secuenciales por pasada.
  - **Qué:** un solo `INSERT ... SELECT ... WHERE NOT EXISTS` con CTE que cree las alertas
    `AGENT_OFFLINE` de todos los agentes que superen los 2 minutos.
  - **Ojo:** la resolución de alertas online también debe seguir funcionando. Y `createAlert`
    devuelve `null` si ya existe una sin resolver — hay que preservar esa semántica.
  - **Verificar:** test de integración que confirme que se crea la alerta, que no duplica en
    la siguiente pasada, y que se resuelve cuando el agente vuelve.
  - **Nota:** los dos CTE (`inserted` y `resolved`) tocan conjuntos disjuntos de alertas, así
    que no necesitan verse entre sí. Un agente con `last_seen` nulo se ignora igual que antes:
    ni crea ni resuelve. La resolución solo alcanza a agentes con heartbeat reciente, para no
    resolver alertas de servidores sin agente. Test que además cuenta que es **una sola**
    consulta para varios agentes.

- [x] **1.2c · Alertas fuera del camino crítico de métricas**
  - **Archivo:** `backend/src/services/agent.service.js:286-408`
  - **Problema:** `saveStats` hace **6-8 queries** por cada muestra de métricas (insert + 3
    SELECT + 3 INSERT/UPDATE de alertas). Con 100 agentes a 10s: ~80 queries/s permanentes.
  - **Qué:** dejar `saveStats` en **una sola query** (el INSERT de métricas) y mover la
    evaluación de umbrales (90%) a un job cada 5 minutos.
  - **Verificar:** test que confirme que una métrica alta sigue generando alerta, ahora vía
    el job. Los 44 tests unitarios siguen verdes.
  - **Nota:** `saveStats` comprueba que el agente existe e inserta con un solo
    `INSERT ... SELECT ... FROM agents WHERE id = $1`; si `rowCount` es 0, el agente no
    existía. El job nuevo es `backend/src/jobs/metric-alerts.job.js` (`*/5 * * * *`, con
    guarda de no-solapamiento), registrado en `server.js`. Evalúa la **última** métrica de
    cada agente con `DISTINCT ON (agent_id)`: la alerta refleja el último valor conocido,
    igual que antes. Un agente sin métricas no genera ni resuelve nada.

- [x] **1.2d · Paginación de alertas**
  - **Archivos:** `backend/src/services/alert.service.js:73-91` (`getAlerts`) y `:142-160`
    (`getActiveAlerts`)
  - **Problema:** `ORDER BY created_at DESC` **sin `LIMIT`** → devuelve el histórico completo.
  - **Qué:** añadir `LIMIT` (por defecto 100) con cursor por `created_at`.
  - **Verificar:** con 10.000 alertas en la BD, la respuesta trae ≤100.
  - **Nota:** máximo 200; el cursor se formatea en PostgreSQL con `to_char` (microsegundos)
    porque `created_at` es `timestamp` sin zona y `Date` de JS solo conserva milisegundos:
    truncar podría saltarse filas. Se pide `limit + 1` para saber si hay página siguiente sin
    un `COUNT` extra, y la respuesta añade `nextCursor`. Un cursor mal formado es **400**, no
    500. El controlador devuelve el `statusCode` del error cuando existe.

- [x] **1.2e · Paginación real de servidores**
  - **Archivo:** `backend/src/services/server.service.js:77-136` y el controlador que lo llama
  - **Problema:** `limit = 50` hardcodeado, el controlador nunca pasa `page`/`limit`, y el
    frontend no puede paginar.
  - **Qué:** leer `page` y `limit` de `req.query` con validación (límite máximo, p. ej. 100),
    y devolver también el total.
  - **Verificar:** `GET /api/server?page=2&limit=10` devuelve 10 distintos; `limit=9999` se
    recorta.
  - **Nota:** `getServers(userId, options)` devuelve `{ servers, total, page, limit }`. El
    controlador responde con esas claves y mantiene `servers` (el frontend no cambia). Un
    `page` o `limit` inválido cae en el valor por defecto (1 y 50); una página fuera de rango
    devuelve lista vacía y `total` correcto, no un error. Verificado también en la E2E.

- [x] **1.2f · Configurar el pool de PostgreSQL**
  - **Archivo:** `backend/src/config/db.js:11`
  - **Problema:** `new Pool({...})` con **defaults** → 10 clientes máximo.
  - **Qué:** añadir `max`, `idleTimeoutMillis`, `connectionTimeoutMillis`, leídos de `env`.
  - **Verificar:** `SHOW max_connections` del cliente vs valor configurado; la app aguanta más
    concurrencia sin `pool.end()`.
  - **Nota:** `DB_POOL_MAX` (10), `DB_POOL_IDLE_TIMEOUT_MS` (10000) y
    `DB_POOL_CONNECTION_TIMEOUT_MS` (5000). Un valor vacío, no numérico o no positivo cae en
    el valor por defecto: no puede dejar el pool a cero ni desactivar los timeouts.

- [x] **1.2g · Health check real**
  - **Archivo:** `backend/src/controllers/health.controller.js`
  - **Problema:** devuelve JSON estático. No comprueba la BD, así que un orquestador daría el
    backend por sano con la BD caída.
  - **Qué:** ejecutar `SELECT 1` y devolver `503` si falla. Añadir `pool` a la respuesta.
  - **Verificar:** parar PostgreSQL → `/api/health` devuelve 503; arrancarlo → 200.
  - **Nota:** ya ejecutaba `SELECT NOW()` pero devolvía **500**. Ahora es `SELECT 1`, `503` al
    fallar y el cuerpo incluye `pool` (`total`, `idle`, `waiting`) en ambos casos. El caso
    503 se cubre con una prueba unitaria que inyecta un pool que rechaza; el 200 real, contra
    la ruta montada. Verificado también en la E2E.

---

### FASE 2 — Cookie httpOnly + refresh rotativo 🟡 · ~3 días

> **BREAKING.** Backend y frontend salen juntos.

#### 2.1 · Backend — infraestructura nueva

- [x] **2.1a · Generalizar la utilidad de tokens**
  - **Archivo:** nuevo `backend/src/utils/token.util.js`, **refactorizando** (no duplicando)
    `backend/src/utils/admin-session-token.util.js`
  - **Qué:** extraer la lógica HMAC+pepper ya existente y bien probada para que la usen tanto
    las sesiones administrativas como los refresh tokens. **Cuidado:** ese módulo tiene tests
    que verifican que NO expone el pepper. Esos tests deben seguir verdes.
  - **Verificar:** los tests de `admin-session-token.util.test.js` siguen verdes tras el refactor.
  - **Nota:** `token.util.js` expone `createTokenUtil({ pepperEnvName, invalidTokenMessage,
    invalidConfigMessage })`; el pepper se sigue leyendo en **cada** llamada, no al cargar el
    módulo. `admin-session-token.util.js` queda como envoltorio que fija el pepper
    `ADMIN_SESSION_TOKEN_PEPPER` y los mensajes, y mantiene exactamente los dos exports
    públicos que el test comprueba con `Object.keys`. El test del pepper (no se exporta, no se
    imprime, no depende de la BD) pasa sin cambios. Los 15 tests del fichero original siguen
    verdes, y el ciclo real de sesión administrativa se revalida en la E2E del backend.

- [x] **2.1b · Tabla `refresh_tokens`**
  - **Archivo:** nuevo `backend/migrations/xxx_refresh_tokens.sql`
  - **Qué:** `CREATE TABLE IF NOT EXISTS refresh_tokens` con: id, user_id, token_hash
    (HMAC, nunca el token), family_id (para detectar reutilización), expires_at,
    revoked_at, created_at, `replaced_by`.
  - **Aprobado por el usuario.** No toca ninguna tabla existente.
  - **Verificar:** el SQL es idempotente (ejecutarlo 2 veces no falla).
  - **Nota:** `backend/migrations/20261019_refresh_tokens.sql`. `token_hash char(64)` con
    `UNIQUE`, `family_id uuid NOT NULL`, FK a `users` con `ON DELETE CASCADE` y
    `replaced_by` autorreferente con `ON DELETE SET NULL`. Índices por `family_id` (revocar
    una familia es la operación crítica), `user_id` y `expires_at`. Aplicada dos veces en
    `serverhub_test` y en `serverhub` sin error. El test
    `tests/integration/refresh-tokens-migration.test.js` (4 casos) la aplica **dos veces**
    sobre un esquema temporal aislado con su propia tabla `users`, y comprueba columnas,
    unicidad, FKs e índices.

- [x] **2.1c · Servicio de refresh tokens**
  - **Archivo:** nuevo `backend/src/services/refresh-token.service.js`
  - **Qué:** emitir, rotar, revocar. **Detección de reutilización**: si llega un refresh
    token ya rotado, se revoca **toda la familia** (robo de token detectado).
  - **Verificar:** tests unitarios — rotación OK, reutilización revoca la familia, token
    expirado rechazado, token de otro usuario rechazado.
  - **Nota:** `issueRefreshToken`, `rotateRefreshToken` y `revokeRefreshToken`. La rotación
    usa una transacción con `FOR UPDATE`, de modo que dos peticiones simultáneas no rotan el
    mismo token dos veces. Un rechazo por reutilización **confirma** la revocación de la
    familia antes de lanzar el error (si se lanzara dentro de la transacción, el `ROLLBACK`
    desharía la revocación). Todos los fallos devuelven el mismo mensaje
    (`"Refresh token inválido"`, `statusCode` 401) para no distinguir token inexistente,
    caducado o reutilizado. `revokeRefreshToken` borra la fila y es idempotente.
    `REFRESH_TOKEN_PEPPER` se valida al arrancar (`env.js`), con 64 hex y distinto de
    `JWT_SECRET` y del pepper de sesión administrativa.
  - **Sobre la verificación:** los casos son de **integración** y no unitarios, porque el
    servicio es SQL: se prueban contra PostgreSQL real con 7 casos (`refresh-token.service.test.js`),
    incluida la comprobación del estado de las filas tras cada operación. El recorrido HTTP
    llega en 2.2b.

- [x] **2.1d · Middleware CSRF**
  - **Archivo:** nuevo `backend/src/middlewares/csrf.middleware.js`
  - **Qué:** double-submit token. Activo por defecto.
  - **Contexto:** como `VITE_API_URL` apunta a otro origen, en producción serán dominios
    distintos → `SameSite=None` y CSRF obligatorio. Si acabarais en mismo dominio,
    `SameSite=Strict` bastaría. Soportar ambos vía env (`COOKIE_SAMESITE`, `COOKIE_SECURE`).
  - **Nota:** montado globalmente en `app.js`, después de `cookie-parser` (dependencia nueva).
    Exige `sh_csrf` + `X-CSRF-Token` solo en peticiones de escritura que traigan cookie de
    sesión (`sh_at` o `sh_rt`); así los clientes que usan `Authorization` no se rompen. La
    comparación es `timingSafeEqual` y un desajuste es **403** con mensaje fijo. Helpers
    `setCsrfCookie`/`clearCsrfCookie` y constantes de cookies en `utils/cookie.util.js`, que
    reutilizará 2.2b. `SameSite=None` fuerza `Secure`; un valor inválido cae en `lax`.
  - **Validación:** 8 tests unitarios del middleware y 5 de integración contra la app montada
    (403 real con cookie y sin token; con token sigue y falla por credenciales; métodos
    seguros y peticiones sin cookies no se bloquean).

- [x] **2.1e · Validador de entrada de auth**
  - **Archivo:** nuevo `backend/src/validators/auth.validator.js`
  - **Qué:** Joi para email, contraseña (mín. 10, mayúscula, minúscula, dígito) y nombre.
    Aplicar en `routes/auth.routes.js`.
  - **Ojo:** **no romper usuarios existentes.** La política aplica solo a registro y a cambio
    de contraseña, no al login.
  - **Nota:** `validateRegister` se monta **solo** en `/register`, después del rate limit.
    Nombre 2–80 (con `trim`), correo válido de hasta 254 y contraseña 10–72. El máximo de 72
    es el límite de bcrypt: lo que pase de ahí se ignora al hashear. Los campos desconocidos
    se descartan (`stripUnknown`) para no romper clientes que envían de más. Un fallo
    devuelve **400** con `{ success: false, message }`, el mismo contrato que ya usaba el
    controlador.
  - **Validación:** 5 tests unitarios del validador y 4 de integración contra la ruta: la
    contraseña débil no crea el usuario, el correo inválido da 400, el registro válido sigue
    dando 201 y un usuario con contraseña corta creada antes de la política **inicia sesión
    correctamente**.

#### 2.2 · Backend — modificar

- [x] **2.2a · `auth.middleware.js` lee la cookie**
  - **Archivo:** `backend/src/middlewares/auth.middleware.js`
  - **Qué:** leer el access token de `req.cookies` primero, con **fallback a la cabecera
    `Authorization`** durante la transición. Así un API client existente no se rompe de golpe.
  - **Verificar:** login con cookie funciona; petición con header antiguo sigue funcionando.
  - **Nota:** `sh_at` tiene prioridad: si la cookie existe y es inválida, la petición es
    **401** aunque la cabecera traiga un JWT bueno. Es deliberado: una cabecera vieja no debe
    resucitar una sesión que el navegador ya cerró. `Bearer` sigue aceptándose, incluida la
    cabecera mal formada cuando hay cookie válida.
  - **Validación:** 5 tests de integración contra la app montada con un JWT firmado en la
    prueba: cabecera sola, cookie sola, prioridad de cookie, sin credenciales y cabecera
    mal formada.

- [x] **2.2b · Rutas de refresh y logout**
  - **Archivo:** `backend/src/routes/auth.routes.js`,
    `backend/src/controllers/auth.controller.js`
  - **Qué:** añadir `POST /api/auth/refresh` y `POST /api/auth/logout`.
  - **Flujo esperado:**
    ```
    login   → Set-Cookie sh_at (15 min, httpOnly, secure, SameSite)
            → Set-Cookie sh_rt (30 días, httpOnly, secure, SameSite)
            → body: { user }   ← ya NO devuelve el token
    refresh → rota sh_rt, emite sh_at nuevo, detecta reutilización
    logout  → DELETE de la fila + borra ambas cookies
    ```
  - **Nota:** el login devuelve `{ success, user, csrfToken }` (el `csrfToken` es necesario
    para clientes en otro origen, que no pueden leer la cookie CSRF). También deja `sh_csrf`.
    El JWT de acceso pasa de 24h a **15m** (`signAccessToken`). `refresh` rota y emite las
    tres cookies; un token inválido/reutilizado responde **401** y borra cookies, pero un
    fallo de BD responde **500 sin borrarlas** (la sesión puede reintentar). `logout` es
    idempotente: sin cookie también responde 200. Se añade `GET /api/auth/csrf`, no previsto
    en el plan: tras recargar la página se pierde el token en memoria y hace falta recuperarlo
    sin cerrar sesión.
  - **Validación:** 6 tests de integración (`auth-refresh-logout-route.test.js`) y **9
    comprobaciones nuevas en la E2E** (sección [13]): perfil solo con cookie, refresh sin
    CSRF → 403, rotación real de `sh_rt`, reutilización → 401, familia revocada, endpoint
    CSRF, logout con borrado de cookies y refresh inutilizable después.

- [x] **2.2c · Endurecer el hash de contraseña**
  - **Archivo:** `backend/src/services/auth.service.js:27`
  - **Qué:** `bcrypt.hash(password, 10)` → `12`. El coste 12 ya se usa para las contraseñas
    administrativas (`server.service.js:30-33`); unificar.
  - **Ojo:** subir el coste **no invalida** hashes existentes — bcrypt verifica y rehashea
    en el siguiente login exitoso si se implementa el rehash.
  - **Nota:** el coste queda en la constante `BCRYPT_ROUNDS`, junto al hash igualador, que ya
    era de coste 12. Así los dos caminos de login (usuario real y correo inexistente) gastan
    lo mismo. Los hashes antiguos de coste 10 siguen verificando: no se implementó el rehash
    automático para no escribir en cada login. Verificado en la integración que un registro
    nuevo produce un hash de 12 rondas y que `compare` lo acepta.

#### 2.3 · Frontend

- [x] **2.3a · `apiClient.js` — credenciales y reintento**
  - **Archivo:** `frontend/src/services/apiClient.js`
  - **Qué:** añadir `credentials: 'include'`, **eliminar** `localStorage.getItem("token")`, e
    implementar **reintento único**: si llega 401 → llamar a `/api/auth/refresh` → si también
    falla, redirigir a `/login`.
  - **Ojo crítico:** el código actual redirige a `/login` **inmediatamente** ante cualquier
    401. Con ese comportamiento el refresh **nunca** se intentará. Hay que reescribir el flujo.
  - **Nota:** `apiFetch(ruta, opciones)` centraliza `credentials`, la cabecera CSRF y el
    reintento; `apiRequest` devuelve la `Response` cruda para descargas/subidas. El token CSRF
    vive en memoria (`setCsrfToken`) con respaldo en la cookie legible `sh_csrf` para
    sobrevivir a recargas. Varias peticiones simultáneas comparten **una sola** promesa de
    refresh (rotar dos veces se detectaría como reutilización). Las rutas de login/registro/refresh
    quedan exentas del reintento para no perder el mensaje de error. `handleResponse` se eliminó:
    todos los servicios usan ya `apiFetch`/`apiRequest`.

- [x] **2.3b · Quitar `Authorization: Bearer` de los servicios**
  - **Archivos:** los ~10 ficheros de `frontend/src/services/` que añaden el header
    (`authService.js`, `adminSessionService.js`, `serverService.js`, `fileService.js`,
    `serviceService.js`, `systemService.js`, `dashboardService.js`, `alertService.js`,
    `registrationKeyService.js`, `technologyService.js`)
  - **Qué:** eliminar el header y añadir `credentials: 'include'`.
  - **Ojo:** `adminSessionService.js` mantiene su token propio de sesión administrativa
    (`x-admin-session`), que **no** cambia — ese sigue en `sessionStorage` y en cabecera.
  - **Nota:** todos los servicios usan ya `apiFetch`/`apiRequest`; los componentes dejaron de
    leer `localStorage.getItem("token")` y de pasar el token como primer argumento. La sesión
    administrativa sigue viajando en `x-admin-session` (su token no se toca).

- [x] **2.3c · `ProtectedRoute` valida contra `/profile`**
  - **Archivo:** `frontend/src/components/routing/ProtectedRoute.jsx`
  - **Qué:** ya no puede leer el token de `localStorage`. Debe llamar a `/api/auth/profile`
    (o usar un contexto de autenticación en memoria).
  - **Verificar:** ruta protegida sin sesión → redirige; con sesión → entra; al pulsar
    atrás tras logout → no entra.
  - **Nota:** `ProtectedRoute` y `GuestRoute` consultan `/api/auth/profile`. La primera
    permite el refresh automático (un `sh_at` caducado con `sh_rt` válido no expulsa al
    usuario); la segunda usa `sinReintento` para que `/register` no rebote a `/login` sin
    sesión. Mientras se resuelve la consulta, `ProtectedRoute` no pinta nada para evitar el
    parpadeo del login.

---

### FASE 3 — Autenticación de agente y streams 🔴 · ~2 días

> **BREAKING.** Backend y agente salen juntos, con flag de rollout gradual.

- [x] **3.1 · Ligar la firma a método + ruta**
  - **Archivos:** nuevo `backend/src/utils/agent-signature.util.js`, nuevo
    `backend/src/services/agent-auth.service.js`, `backend/src/middlewares/agent-auth.middleware.js`,
    `serverhub-agent/src/utils/signature.js` y los 6 servicios del agente que firman.
  - **Problema:** hoy la firma es `HMAC(secret, JSON.stringify(req.body))`. **No incluye el
    método ni la ruta**, así que una firma válida se puede replayear contra otro endpoint
    dentro de la ventana de 30s.
  - **Qué (backend y agente, a la vez):**
    ```
    firma = HMAC(secret, `${method}\n${path}\n${timestamp}\n${nonce}`)
    ```
  - **Nota:** el path firmado es el de la URL sin query (`req.originalUrl` sin `?`). La
    validación de timestamp, nonce y firma vive en `agent-auth.service.js`, compartida por
    los dos middlewares. La firma antigua se prueba solo si la nueva falla **y** el modo es
    legacy. Un nonce se guarda solo después de que toda la validación pase.

- [x] **3.2 · `authenticateAgentStream` con validación completa**
  - **Archivo:** `backend/src/middlewares/agent-stream.middleware.js`
  - **Problema:** hoy **solo comprueba que el token exista**. Sin HMAC, sin nonce, sin
    timestamp, sin caducidad. Los endpoints de streaming de archivos son mucho más débiles
    que el resto de la autenticación de agente.
  - **Qué:** aplicar la misma validación completa. Pero los streams llevan **cuerpo
    binario**, así que la firma debe cubrir método+ruta+timestamp+nonce, **no** el body.
  - **Archivos afectados:** `routes/transfer-stream.routes.js:20-24`,
    `routes/upload-stream.routes.js:19-23`, `serverhub-agent/src/services/transfer.service.js`
  - **Nota:** el agente manda `X-Agent-Timestamp` y `X-Agent-Nonce` en los dos streams. En
    `strict` un stream sin firma es 401. En `legacy` se acepta el token solo (comportamiento
    anterior) para no cortar las transferencias de agentes sin migrar; si la firma está
    presente, se valida siempre. Es el único resto del esquema antiguo y desaparece al
    activar `strict`.

- [x] **3.3 · Comprobar `server_id` en subida por stream**
  - **Archivo:** `backend/src/controllers/upload-stream.controller.js`
  - **Problema:** asimetría — `receiveStream` **sí** valida que el agente pertenezca al
    servidor de la transferencia (`transfer-stream.controller.js:49-62`), pero
    `receiveUploadStream` **no**. Un agente con cualquier token válido podría secuestrar un
    stream de subida ajeno.
  - **Qué:** replicar la validación de `server_id`.
  - **Nota:** la comprobación lee la fila real de `file_transfers` y responde 403 antes de
    tocar el registry o el flujo. Se validó con dos agentes de servidores distintos.

- [x] **3.4 · Flag de rollout `AGENT_AUTH_MODE`**
  - **Archivos:** `backend/src/config/env.js`,
    `backend/src/middlewares/agent-auth.middleware.js`
  - **Qué:** modo `legacy` (acepta la firma antigua) o `strict` (solo la nueva). Permite
    migrar los agentes sin downtime.
  - **Orden de despliegue:** backend en `legacy` → migrar agentes → activar `strict`.
  - **Nota:** por defecto `legacy`. Un valor distinto de `legacy`/`strict` **aborta el
    arranque**: caer en legacy por una errata dejaría la firma débil activa sin avisar.

---

### FASE 4 — Estado intercambiable (sin Redis) 🟢 · ~1 día

> Objetivo: que el backend pueda escalar a varias réplicas más adelante **sin reescribir nada**.

- [x] **4.1 · Abstraer el nonce store**
  - **Archivo:** `backend/src/utils/nonce-store.js` → interfaz + impl. en memoria por defecto
  - **Por qué:** hoy está en memoria por instancia, así que con 2 réplicas el replay protection
    se rompe (un nonce usado en la réplica A valdría en la B).
  - **Nota:** la interfaz es `consume(nonce)`, que devuelve `true` solo la primera vez y evita
    la carrera entre comprobar y guardar. La implementación en memoria usa TTL de 30 s con
    limpieza perezosa (sin un `setTimeout` por nonce) y `setNonceStore` permite inyectar otra.
    `agent-auth.service.js` consume el nonce solo después de validar firma y timestamp.

- [x] **4.2 · Abstraer los registries de transfer y upload**
  - **Archivos:** `backend/src/services/transfer-stream-registry.service.js`,
    `backend/src/services/upload-stream-registry.service.js`
  - **Por qué:** guardan conexiones `res` en un `Map` en memoria → se pierden al reiniciar y
    no funcionan con varias instancias.
  - **Nota:** la mecánica común vive en `services/stream-registry.service.js`
    (`createStreamRegistry`). Los dos ficheros existentes son envoltorios y conservan sus
    exports, así que los controladores no cambian. La entrada sigue guardando objetos vivos;
    la interfaz aísla el resto para poder sustituirla.

- [x] **4.3 · Guardas de no-solapamiento en los 2 jobs que faltan**
  - **Archivos:** `backend/src/jobs/agent-offline.job.js`,
    `backend/src/jobs/metrics-cleanup.job.js`
  - **Por qué:** `admin-session-cleanup.job.js` ya tiene su guarda `isRunning` (líneas 67-172)
    pero estos dos no. Dos pasadas solapadas pueden duplicar trabajo.
  - **Nota:** ambos exponen ahora `run*` para probar una pasada sin esperar al cron, además de
    `start`/`stop`. La guarda se libera siempre en `finally`, también cuando el servicio lanza.

- [x] **4.4 · TTL y limpieza en los registries**
  - **Por qué:** si un cliente abandona la conexión sin cerrar bien, la entrada queda en el Map
    para siempre.
  - **Nota:** cada entrada caduca tras `STREAM_REGISTRY_TTL_MS` (1 hora por defecto). Un barrido
    cada `STREAM_REGISTRY_SWEEP_MS` (60 s) elimina las caducadas y destruye las conexiones.
    Durante un stream activo, cada bloque recibido aplaza la expiración.

---

### FASE 5 — Agente en Linux 🟢 · ~1 día

- [x] **5.1 · Permisos correctos en el fichero de credenciales**
  - **Archivo:** `serverhub-agent/src/services/credentials.service.js:68`
  - **Problema:** `fs.writeFileSync` sin `mode` → se crea con `0644`, o sea **el secreto del
    agente es legible por cualquier usuario del sistema**. Confirmado: **cero llamadas a
    `chmod` en todo el repositorio**.
  - **Qué:** `mode: 0o600` en la escritura, y `chmod` correctivo si el fichero ya existía.
  - **Nota:** la escritura usa `mode: 0o600` y después un `chmod` explícito en POSIX, porque
    el modo de `writeFileSync` solo se aplica al crear. En Windows no se aplica `chmod`.
    **Validado en Ubuntu 24.04 LTS (WSL2):** los dos tests de permisos ya no se omiten; como
    usuario normal la ruta cae en `~/.serverhub` (directorio `700`, fichero `600`), como root
    usa `/etc/serverhub` (`700/600`), un fichero previo `0644` se corrige a `0600` y otro
    usuario recibe `Permission denied`. También se arrancó `node src/index.js` como `shuser`:
    crea el lock, llega a "Agente operativo" y no falla por `EACCES`.

- [x] **5.2 · Dejar de loguear el token**
  - **Archivo:** `serverhub-agent/src/agente.js:90`
  - **Problema:** al arrancar imprime `🔑 Token: ${credentials.agentToken}` en el log.
  - **Qué:** quitarlo o enmascararlo (`agt_****abcd`).
  - **Nota:** se añadió `enmascararToken` (`agt_****abcd`). Además se eliminó el volcado
    completo de `resultado` tras el registro: el backend devuelve `agentToken` y
    `agentSecret` en ese objeto, así que también filtraba el secreto. Ahora solo se registra
    `resultado.agentId`.

- [x] **5.3 · Ruta de credenciales con fallback**
  - **Archivo:** `serverhub-agent/src/services/credentials.service.js:5-19`
  - **Problema:** en Linux la ruta es fija `/etc/serverhub/credentials.json` y
    `ensureDirectory()` llama a `fs.mkdirSync` **sin try/catch** (línea 29) → si el agente no
    corre como root, revienta con `EACCES` y **no arranca**.
  - **Qué:** orden de resolución `$SERVERHUB_CREDENTIALS_PATH` → `/etc/serverhub` →
    `~/.serverhub`. Con `mkdirSync` protegido.
  - **Nota:** `/etc/serverhub` se elige solo si el usuario puede crearlo/escribirlo
    (`mkdirSync` + `accessSync`). Si no, se usa `~/.serverhub`. La ruta se resuelve con
    `path.posix`/`path.win32` según la plataforma y `mkdirSync` lanza un error explicativo si
    tampoco se puede crear el directorio elegido.

- [x] **5.4 · Unidad systemd**
  - **Archivos:** nuevo `serverhub-agent/systemd/serverhub-agent.service`,
    `serverhub-agent/scripts/install.sh`, `.gitattributes`
  - **Por qué:** hoy no hay forma de instalar el agente como servicio; hay que hacerlo a mano.
  - **Nota:** la unidad fija
    `SERVERHUB_CREDENTIALS_PATH=/var/lib/serverhub/credentials.json`, reinicia con
    `Restart=on-failure` y ejecuta como `root` por defecto: el agente administra servicios y
    archivos de todo el sistema, así que un usuario sin privilegios o un sandbox de filesystem
    romperían esas operaciones. `--user` permite cambiarlo con una advertencia. El instalador
    exige root, valida Node 18, copia a `/opt/serverhub-agent`, ejecuta `npm ci --omit=dev`,
    opcionalmente registra el agente y habilita el servicio. **Validado en Ubuntu 24.04 LTS
    (WSL2, systemd 255):** instalación real, `systemctl enable/start/status`, arranque tras
    reiniciar WSL, parada/arranque controlados y recuperación tras `SIGKILL`
    (`NRestarts=1`, vuelve a `active`). La prueba destapó que el lock de instancia única
    quedaba huérfano tras un `kill -9` y bloqueaba el reinicio; ahora `lock.js` comprueba
    el PID y solo rechaza el arranque si sigue vivo. También crea `src/runtime` si falta,
    para que el agente arranque desde un clon limpio y no solo desde `/opt`.

- [x] **5.5 · Declarar la versión de Node**
  - **Archivos:** los 3 `package.json` (backend, frontend, serverhub-agent)
  - **Qué:** `"engines": { "node": ">=18" }`. Express 5 y systeminformation 5.x ya lo exigen.
  - **Nota:** añadido en backend, frontend y agente. El instalador rechaza Node < 18 antes de
    copiar nada. El entorno de validación usa Node v24.21.0.

---

### FASE 6 — Calidad y CI 🟢 · ~2 días

- [x] **6.1 · Arreglar los 7 errores de lint del frontend**
  - **Archivos:** `frontend/src/components/servers/ServiceManager.jsx`,
    `frontend/src/components/ui/Toast.jsx`, `frontend/src/pages/Servers.jsx`, y los restantes
    que dé `npm run lint`
  - **Qué:** `react-hooks/set-state-in-effect` (mover la carga a un event handler o usar un
    hook de datos) y `react-refresh/only-export-components` (separar el helper del componente).
  - **Verificar:** `npm run lint` → **0 errores**. Primer momento en que queda verde.
  - **Nota:** `react-refresh` se cerró sacando `levelClass` a `utils/metricLevel.js` y el
    contexto de toasts a `ui/toastContext.js`. Las cargas que disparaban
    `set-state-in-effect` se movieron dentro del efecto con cancelación al desmontar, y el
    error se aplica después del `await` (no en el `catch`, que puede ejecutarse de forma
    sincrónica). Queda en **0 errores y 0 warnings**. Recorrido real en Chrome headless:
    login, dashboard con alertas y métricas, alta de servidor, panel administrativo, pestañas
    de servicios y archivos, y toast de cierre de sesión.

- [x] **6.2 · GitHub Actions**
  - **Archivo:** nuevo `.github/workflows/ci.yml`
  - **Qué:** en cada push, ejecutar `npm run test:unit` (backend), `npm run lint` y
    `npm run build` (frontend). Los tests de integración se disparan solo si existe el
    secreto `DATABASE_URL_TEST`.
  - **Nota:** cuatro jobs: `backend-unit`, `frontend`, `agent` y `backend-integration`.
    El de integración se omite si el secreto no está configurado y, cuando existe, usa
    `npm run test:integration:ci`, que ejecuta los archivos en serie. La suite comparte
    una sola base y varias pruebas hacen limpiezas globales; en paralelo se pisaban.
    Validado con `actionlint` 1.7.12 (0 avisos) y con los mismos comandos en local:
    unit **110**, lint **0/0**, build ✅, agente **25** (+2 omitidos) e integración
    **282** en serie.

- [x] **6.3 · Tests donde no hay cobertura**
  - **Por qué:** hoy el ~100% del testing está en `admin-session`. **Cero tests** de auth,
    servidores, archivos, comandos, agente y frontend.
  - **Orden de prioridad:** auth (el camino más ofensivo) → servidores → archivos → comandos.
  - **Nota:** se cubrieron las cuatro áreas prioritarias con **46 pruebas de integración
    nuevas**: alta, listado, propiedad, actualización, borrado con agente y auditoría,
    métricas, agente y clave administrativa de servidores; ciclo completo de
    `file-transfer` y creación de transferencias por HTTP; recogida y cierre de comandos
    por el agente firmado y descarga acotada por propietario; y el caso de registro sin
    campos. Se amplió la limpieza del helper para borrar también `SERVER_CREATED` y
    `SERVER_DELETED` (sin clave foránea). El frontend estrena `npm test` con **17
    pruebas** de `metricLevel`, `techCatalog` y `apiClient` (CSRF, refresh compartido,
    reintento y redirección), sin dependencias nuevas. La integración pasa de **282 a
    328** y CI ejecuta también los tests del frontend.

- [x] **6.4 · Documentación y limpieza final**
  - **Archivos:** `.env.example` en backend (hoy no existe en ningún sitio),
    `README.md`, `ARCHITECTURE.md`, `DOCUMENTACION.md`
  - **Qué:** documentar las variables de entorno, las versiones de Linux soportadas
    (hoy no se menciona ninguna) y los nuevos flujos de autenticación.
  - **Nota:** `backend/.env.example` incluye todas las variables del backend. Los tres
    documentos describen cookies, refresh rotatorio, CSRF, firma del agente, nonces,
    sesión administrativa renovable, transferencias y el instalador systemd. Se
    declaran Ubuntu 20.04+, Debian 11+, RHEL/CentOS Stream/Rocky/AlmaLinux 9+,
    Fedora 38+ y Windows 10/11 o Server 2016+. También se corrigieron afirmaciones
    obsoletas sobre migraciones, pruebas y el arranque sin `JWT_SECRET`.

- [x] **6.5 · Logger real**
  - **Archivo:** nuevo `backend/src/utils/logger.js` (el fichero vacío se borró en 0.5)
  - **Por qué:** todo el backend usa `console.log`/`console.error`.
  - **Nota:** una línea JSON por evento (`timestamp`, `level`, `message`, `context`
    opcional). Niveles `error`/`warn`/`info`/`debug`; `LOG_LEVEL` se lee en cada llamada,
    por defecto `info`, y un valor inválido cae en `info`. `info`/`debug` van a stdout y
    `warn`/`error` a stderr. Normaliza `Error` y sobrevive a contextos circulares. No
    depende de `env.js`, así que los errores de configuración se registran antes de
    validar el entorno. Solo `logger.js` usa `console` en `backend/src` (test de
    regresión).

---

## 8. Registro de ejecuciones

> Añadir una fila por tarea completada. Es lo primero que hay que leer para saber qué se hizo.

| Fecha | Tarea | Ficheros tocados | Verificación | Notas |
|---|---|---|---|---|
| 2026-10-17 | **0.1** Rate limit en login y registro | `middlewares/auth-rate-limit.middleware.js` (nuevo), `routes/auth.routes.js`, `tests/unit/middlewares/auth-rate-limit.middleware.test.js` (nuevo), `DOCUMENTACION.md`, `README.md` | unit 44→**52 pass / 0 fail** · integ **163 pass / 0 fail** | 8 tests nuevos. Login 10/15min, registro 6/15min, ambos por IP. Documentado en DOCUMENTACION.md §9 y README |
| 2026-10-17 | **0.2** Enumeración de usuarios | `services/auth.service.js`, `tests/integration/auth.service.test.js` (nuevo), `DOCUMENTACION.md` | integ 163→**170 pass / 0 fail** · unit **52 pass** | 7 tests. Corregido canal de temporización (0,8 ms vs 226,2 ms). Test de regresión validado revirtiendo la corrección |
| 2026-10-17 | **0.3** Cabeceras de seguridad (helmet) | `package.json`, `package-lock.json`, `app.js`, `tests/integration/security-headers.test.js` (nuevo), `DOCUMENTACION.md` | integ 170→**177 pass / 0 fail** · unit **52 pass** | `helmet@8.3.0`. HSTS y `upgrade-insecure-requests` solo en producción. **Nota:** `npm audit` reporta 3 vulnerabilidades altas en `braces`→`chokidar`→`nodemon`, solo devDependency, sin impacto en producción |
| 2026-10-17 | **0.4** Borrar endpoint mock público | `controllers/server.controller.js`, `routes/server.routes.js`, `DOCUMENTACION.md`, `tests/integration/removed-endpoints.test.js` (nuevo) | integ 177→**185 pass / 0 fail** | `GET /api/server/info` ya no es público. Descubierto el defecto de la **0.8** |
| 2026-10-17 | **0.5** Borrar 9 archivos vacíos | 9 ficheros de `backend/src/` eliminados | integ **185 pass / 0 fail** | Ninguno estaba referenciado. Test que verifica que no se cuele ningún fichero vacío nuevo |
| 2026-10-17 | **0.6** Polling 1s → 10s | `agent/src/services/command-poll.service.js`, `agent/package.json`, `agent/tests/command-poll.service.test.js` (nuevo), `ARCHITECTURE.md` | agente **6 pass** | ⚠️ **REVERTIDO**, ver fila siguiente |
| 2026-10-18 | **0.6b** Polling revertido a 1s + consulta de 3→1 + índice | `agent/src/services/command-poll.service.js`, `backend/src/services/command.service.js`, `backend/migrations/20261018_agent_commands_polling_index.sql` (nuevo), `README.md`, `ARCHITECTURE.md`, `backend/tests/integration/command.service.test.js` (nuevo), `backend/tests/integration/command-polling-cost.test.js` (nuevo), test del agente | unit **52** · integ 185→**199** · agente **6** · lint:com **OK** | 14 tests nuevos. Bug detectado por test: `UPDATE...RETURNING` no garantiza orden, se ordena en JS. Índice verificado con `EXPLAIN` + `enable_seqscan=off` |
| 2026-10-18 | **0.8** Id no numérico filtraba PostgreSQL | `backend/src/middlewares/validate-params.middleware.js` (nuevo), `routes/server.routes.js`, `routes/admin-session.routes.js`, `routes/transfer.routes.js`, `routes/command.routes.js`, `backend/tests/integration/validate-params.test.js` (nuevo), test de `removed-endpoints`, `DOCUMENTACION.md` | unit **52** · integ 199→**206** · agente **6** | 7 tests que recorren **34 rutas × 12 ids inválidos**. Regresión validada desactivando el middleware. 0 fugas |
| 2026-10-18 | **0.10** Validación E2E | `backend/scripts/e2e-validacion.js` (nuevo), `backend/package.json`, 2 tests de regresión en `validate-params.test.js`, `PLAN_REMEDIACION.md` | E2E **43/43** · unit **52** · integ 206→**208** · agente **6** | **Encontró un bug crítico de la 0.8**: matcher de rutas que hacía imposible abrir sesión administrativa. Regresión validada reintroduciendo el fallo |
| 2026-10-18 | **0.11** Validación E2E del agente real | `serverhub-agent/scripts/e2e-agente.js` (nuevo), `serverhub-agent/package.json`, `backend/scripts/e2e-validacion.js`, `PLAN_REMEDIACION.md` | E2E agente **10/10** · E2E backend **50/50** · unit **52** · integ **208** | Ejecuta el agente real contra el backend real. Cerró los huecos de validación de 0.3 y 0.4 |
| 2026-10-18 | **1.0 + 1.1** Preflight e índices | `backend/scripts/db-preflight.js` (nuevo), `backend/scripts/verificar-indices.js` (nuevo), `backend/migrations/20261018_performance_indexes.sql` (nuevo), `backend/package.json`, `PLAN_REMEDIACION.md` | unit **52** · integ **208** · E2E **50/50** · E2E agente **10/10** | 4 índices verificados con `EXPLAIN` sobre 120k filas (ROLLBACK). El preflight evitó un índice redundante |
| 2026-10-18 | **1.2a** Ventana del dashboard | `backend/src/services/dashboard.service.js`, `backend/scripts/db-medir-dashboard.js` (nuevo), `backend/migrations/20261018_performance_indexes.sql` (+1 índice), `backend/scripts/verificar-indices.js`, `backend/tests/integration/dashboard.service.test.js` (nuevo), `backend/package.json`, `DOCUMENTACION.md` | unit **52** · integ 208→**215** · E2E **50/50** | Medido: 600-1200 ms → 10-20 ms (50-120x). Índice `created_at` añadido porque `(agent_id, created_at)` hacía 301 búsquedas |
| 2026-10-19 | **1.2b** `checkOfflineAgents` en una consulta | `backend/src/services/alert.service.js`, `backend/tests/integration/alert.service.test.js` (nuevo) | unit **62** · integ 237 · E2E **58/58** | De ~750 consultas por pasada (500 agentes) a **1**. 5 tests: crea, no duplica, resuelve, ignora `last_seen` nulo y confirma una sola consulta. Semántica de `createAlert` preservada |
| 2026-10-19 | **1.2c** Alertas fuera del camino de métricas | `backend/src/services/agent.service.js`, `backend/src/services/alert.service.js`, `backend/src/jobs/metric-alerts.job.js` (nuevo), `backend/src/server.js`, `backend/tests/integration/metric-alerts.test.js` (nuevo), `backend/tests/unit/jobs/metric-alerts.job.test.js` (nuevo), `DOCUMENTACION.md` | unit 52→**62** · integ 215→**237** · E2E **58/58** | `saveStats` de 6-8 consultas a **1** (verificado contando llamadas). Job `*/5` con guarda. La alerta sale del job y la E2E la ve por `GET /api/alerts` |
| 2026-10-19 | **1.2d** Paginación de alertas | `backend/src/services/alert.service.js`, `backend/src/controllers/alert.controller.js`, `backend/tests/integration/alert-pagination.test.js` (nuevo), `DOCUMENTACION.md` | integ **237** · E2E **58/58** | Con 10.000 alertas devuelve 100 (máx 200) y `nextCursor`. Cursor formateado en SQL con microsegundos; cursor inválido → 400 |
| 2026-10-19 | **1.2e** Paginación real de servidores | `backend/src/services/server.service.js`, `backend/src/controllers/server.controller.js`, `backend/tests/integration/server-pagination.test.js` (nuevo), `DOCUMENTACION.md` | integ **237** · E2E **58/58** | `page`/`limit` desde `req.query`, máximo 100 y `total` en la respuesta. `GET /api/server?limit=9999` se recorta; página fuera de rango devuelve vacío |
| 2026-10-19 | **1.2f** Pool de PostgreSQL | `backend/src/config/db.js`, `backend/src/config/env.js`, `backend/tests/unit/config/db-pool.test.js` (nuevo), `DOCUMENTACION.md` | unit **62** | `max`, `idleTimeoutMillis` y `connectionTimeoutMillis` desde env, con respaldo seguro ante valores inválidos |
| 2026-10-19 | **1.2g** Health check real | `backend/src/controllers/health.controller.js`, `backend/tests/unit/controllers/health.controller.test.js` (nuevo), `backend/tests/integration/health-route.test.js` (nuevo), `backend/scripts/e2e-validacion.js`, `DOCUMENTACION.md` | unit **62** · integ **237** · E2E **58/58** | `SELECT 1`; 503 al fallar (antes 500) e información del pool. El 503 se prueba inyectando un pool que rechaza; el 200, contra la ruta montada |
| 2026-10-19 | **2.1a** Utilidad de tokens genérica | `backend/src/utils/token.util.js` (nuevo), `backend/src/utils/admin-session-token.util.js`, `DOCUMENTACION.md`, `.gitignore` | unit **62 pass / 0 fail** · integ **237 pass / 0 fail** · E2E **58/58** · `lint:comments` OK | `createTokenUtil` extrae HMAC+pepper. El envoltorio de sesión administrativa conserva sus 2 exports y sus mensajes; los 15 tests del fichero original pasan sin cambios. El ciclo real de sesión administrativa se revalidó en la E2E |
| 2026-10-19 | **2.1b** Tabla `refresh_tokens` | `backend/migrations/20261019_refresh_tokens.sql` (nuevo), `backend/tests/integration/refresh-tokens-migration.test.js` (nuevo), `DOCUMENTACION.md` | integ 237→**241 pass / 0 fail** | Migración aplicada **dos veces** en `serverhub_test` y `serverhub`. El test la ejecuta dos veces sobre un esquema temporal aislado y valida columnas, `UNIQUE (token_hash)`, FKs con CASCADE/SET NULL e índices |
| 2026-10-19 | **2.1c** Servicio de refresh tokens | `backend/src/services/refresh-token.service.js` (nuevo), `backend/src/config/env.js`, `backend/tests/integration/refresh-token.service.test.js` (nuevo), `backend/tests/helpers/database.helper.js`, `backend/tests/unit/config/db-pool.test.js`, `DOCUMENTACION.md` | unit **62 pass / 0 fail** · integ 241→**248 pass / 0 fail** · E2E **58/58** | Emisión, rotación transaccional con `FOR UPDATE`, reutilización revoca la familia, caducidad, aislamiento entre usuarios y revocación idempotente. `REFRESH_TOKEN_PEPPER` validado al arrancar |
| 2026-10-19 | **2.1d** Middleware CSRF | `backend/src/middlewares/csrf.middleware.js` (nuevo), `backend/src/utils/cookie.util.js` (nuevo), `backend/src/app.js`, `backend/src/config/env.js`, `backend/package.json`, `backend/tests/unit/middlewares/csrf.middleware.test.js` (nuevo), `backend/tests/integration/csrf-route.test.js` (nuevo), `DOCUMENTACION.md` | unit 62→**70 pass / 0 fail** · integ 248→**253 pass / 0 fail** · E2E **58/58** · E2E agente **10/10** · `lint:comments` OK | `cookie-parser` añadido. Double-submit solo cuando hay cookie de sesión, comparación en tiempo constante, 403 fijo. `COOKIE_SAMESITE`/`COOKIE_SECURE` con `none` forzando `Secure` |
| 2026-10-19 | **2.1e** Validador de registro | `backend/src/validators/auth.validator.js` (nuevo), `backend/src/routes/auth.routes.js`, `backend/tests/unit/validators/auth.validator.test.js` (nuevo), `backend/tests/integration/auth-validator-route.test.js` (nuevo), `DOCUMENTACION.md` | unit 70→**75 pass / 0 fail** · integ 253→**257 pass / 0 fail** · E2E **58/58** · `lint:comments` OK | Joi en `/register` (no en login): nombre 2–80, correo válido y contraseña 10–72 con mayúscula, minúscula y dígito. Verificado que un usuario con contraseña corta anterior a la política sigue entrando |
| 2026-10-19 | **2.2a** Auth por cookie con fallback | `backend/src/middlewares/auth.middleware.js`, `backend/tests/integration/auth-cookie.middleware.test.js` (nuevo), `DOCUMENTACION.md` | integ 257→**262 pass / 0 fail** · E2E **58/58** · unit **75** | `sh_at` con prioridad sobre `Authorization: Bearer`; la cabecera sigue aceptándose. Verificado con JWT firmado en la prueba: cookie sola, cabecera sola y cookie inválida que gana a una cabecera válida |
| 2026-10-19 | **2.2b** Refresh y logout | `backend/src/controllers/auth.controller.js`, `backend/src/routes/auth.routes.js`, `backend/src/services/auth.service.js`, `backend/src/utils/cookie.util.js`, `backend/tests/integration/auth-refresh-logout-route.test.js` (nuevo), `backend/tests/integration/auth-validator-route.test.js`, `backend/scripts/e2e-validacion.js`, `DOCUMENTACION.md` | unit **75 pass / 0 fail** · integ 262→**268 pass / 0 fail** · E2E **70/70** | Login deja `sh_at`/`sh_rt`/`sh_csrf` y ya no devuelve el token; JWT de acceso a 15m. Refresh rota, reutilización revoca la familia, logout borra. `GET /api/auth/csrf` añadido para recuperar el token tras recargar |
| 2026-10-19 | **2.2c** Coste bcrypt 12 | `backend/src/services/auth.service.js`, `backend/tests/integration/auth.service.test.js`, `DOCUMENTACION.md` | unit **75 pass / 0 fail** · integ 268→**269 pass / 0 fail** · E2E **70/70** | El coste queda en `BCRYPT_ROUNDS = 12`, unificado con el hash igualador y con las contraseñas administrativas. Los hashes antiguos de coste 10 siguen verificando. Test: un registro nuevo produce 12 rondas y `bcrypt.compare` lo acepta |
| 2026-10-19 | **2.3a** `apiClient` con cookies y reintento | `frontend/src/services/apiClient.js`, `frontend/src/services/authService.js`, `frontend/src/pages/Login.jsx`, `frontend/src/pages/Register.jsx`, `frontend/src/components/layout/AppShell.jsx` | build ✅ · lint **7 errores + 1 warning** · Chrome real ✅ | `apiFetch` centraliza `credentials: "include"`, la cabecera CSRF y un **único** reintento 401→`/api/auth/refresh`→`/login`. El CSRF vive en memoria con respaldo en `sh_csrf`; las peticiones concurrentes comparten una sola promesa de refresh. Ya no se escribe el token en `localStorage` |
| 2026-10-19 | **2.3b** Servicios sin `Authorization: Bearer` | 10 servicios de `frontend/src/services/` y 17 componentes/páginas consumidores | build ✅ · lint **7 errores + 1 warning** · Chrome real ✅ | Todos los servicios usan `apiFetch`/`apiRequest`; se elimina `localStorage.getItem("token")` de los consumidores. La sesión administrativa conserva su token propio en `x-admin-session` y `sessionStorage` |
| 2026-10-19 | **2.3c** Rutas contra `/api/auth/profile` | `frontend/src/components/routing/ProtectedRoute.jsx`, `frontend/src/components/routing/GuestRoute.jsx` | Chrome real **12/12** · build ✅ · lint baseline | Login, recarga con sesión, borrado de `sh_at` → refresh automático y reintento, logout, `/dashboard` sin sesión → `/login`, `/register` accesible sin rebote. Sin excepciones de JavaScript |
| 2026-10-17 | **0.7** Código muerto del agente | `agent/src/services/command-poll.service.js` | agente **6 pass / 0 fail** | Borrada `consultarComandos()`. Se **conserva** la ruta backend `/commands/pending`: podría usarla un agente antiguo desplegado |
| 2026-10-17 | **Regla 3 revisada** + condensar comentarios | 9 ficheros de código y tests, `DOCUMENTACION.md`, `backend/scripts/check-comments.js` (nuevo), `backend/package.json`, `PLAN_REMEDIACION.md` | `lint:comments` **OK** · unit **52** · integ **185** · agente **6** | Comentarios de código: **922 → 670 líneas (−27%)**. Peor caso: `auth-rate-limit.middleware.js` de 122 a 34. La regla 3 ahora es medible |
| 2026-10-19 | **3.1** Firma ligada a método y ruta | `backend/src/utils/agent-signature.util.js` (nuevo), `backend/src/services/agent-auth.service.js` (nuevo), `backend/src/middlewares/agent-auth.middleware.js`, `backend/tests/unit/utils/agent-signature.util.test.js` (nuevo), `backend/tests/integration/agent-auth.test.js` (nuevo), `serverhub-agent/src/utils/signature.js` y los 6 servicios del agente, `backend/scripts/e2e-validacion.js`, `serverhub-agent/scripts/e2e-agente.js` | unit 75→**81 pass / 0 fail** · integ 269→**282** · E2E backend **71/71** · E2E agente **12/12** · `lint:comments` OK | Firma = HMAC de `método\nruta\ntimestamp\nnonce`. La E2E comprueba que una firma de `/heartbeat` enviada a `/stats` da 401. El agente real se validó también en `strict`. La E2E del agente se actualizó a cookies + CSRF: seguía leyendo `login.body.token`, eliminado en 2.2b |
| 2026-10-19 | **3.2** Autenticación completa de streams | `backend/src/middlewares/agent-stream.middleware.js`, `serverhub-agent/src/services/transfer.service.js`, `backend/tests/integration/agent-auth-strict.test.js` (nuevo), `DOCUMENTACION.md`, `ARCHITECTURE.md` | integ **282** · E2E backend **71/71** · E2E agente **12/12** · `lint:comments` OK | Timestamp y nonce en cabeceras; misma firma que las rutas JSON. En `strict`, stream sin firma → 401. Un stream con firma válida llega al controlador (404 por transferencia inexistente) |
| 2026-10-19 | **3.3** `server_id` en subida por stream | `backend/src/controllers/upload-stream.controller.js`, `backend/tests/integration/agent-auth.test.js` | integ **282** · E2E backend **71/71** | Dos agentes de servidores distintos contra la misma transferencia: el ajeno recibe 403 y el correcto pasa a la comprobación del registry (404). La fila real de `file_transfers` es la fuente de la comprobación |
| 2026-10-19 | **3.4** Flag de rollout `AGENT_AUTH_MODE` | `backend/src/config/env.js`, `backend/src/middlewares/agent-auth.middleware.js`, `DOCUMENTACION.md` | unit **81** · integ **282** · E2E agente **12/12 en strict** | `legacy` por defecto; `strict` solo firma nueva. Un valor inválido aborta el arranque. En legacy la firma antigua solo se intenta si la nueva falla; en strict no se intenta |
| 2026-10-19 | **4.1** Nonce store abstracto | `backend/src/utils/nonce-store.js`, `backend/src/services/agent-auth.service.js`, `backend/tests/unit/utils/nonce-store.test.js` (nuevo) | unit 81→**89 pass / 0 fail** · integ **282** · E2E backend **81/81** | Interfaz `consume` atómica, implementación en memoria con TTL de 30 s y limpieza perezosa. `agent-auth.service.js` consume el nonce solo tras validar firma y timestamp. El test de replay existente sigue dando 401 |
| 2026-10-19 | **4.2 + 4.4** Registries abstractos con TTL | `backend/src/services/stream-registry.service.js` (nuevo), `backend/src/services/transfer-stream-registry.service.js`, `backend/src/services/upload-stream-registry.service.js`, `backend/src/controllers/transfer-stream.controller.js`, `backend/src/controllers/upload-stream.controller.js`, `backend/src/config/env.js`, `backend/tests/unit/services/stream-registry.service.test.js` (nuevo), `backend/tests/unit/services/stream-registry.wrappers.test.js` (nuevo), `backend/scripts/e2e-validacion.js`, `DOCUMENTACION.md`, `ARCHITECTURE.md` | unit 89→**103 pass / 0 fail** · integ **282** · E2E backend **81/81** | Mecánica común con contrato intacto. TTL de 1 h y barrido de 60 s configurables; al expirar se destruyen las conexiones. **Validado con una descarga y una subida reales** por HTTP: el navegador recibió los bytes y la subida se confirmó tras completar el agente |
| 2026-10-19 | **4.3** Guardas en los jobs restantes | `backend/src/jobs/agent-offline.job.js`, `backend/src/jobs/metrics-cleanup.job.js`, `backend/tests/unit/jobs/stream-jobs.test.js` (nuevo) | unit 103→**110 pass / 0 fail** · integ **282** | `run*` expuesto para probar una pasada. Dos pasadas simultáneas: solo una llega al servicio. La bandera se libera en `finally` y el fallo no detiene el cron |
| 2026-10-19 | **5.1 + 5.3** Permisos 0600 y ruta con fallback | `serverhub-agent/src/services/credentials.service.js`, `serverhub-agent/tests/credentials.service.test.js` (nuevo) | agente 6→**25 pass / 0 fail** (2 omitidos en Windows) | `mode: 0o600` + `chmod` correctivo. Ruta: `SERVERHUB_CREDENTIALS_PATH` → `/etc/serverhub` si se puede escribir → `~/.serverhub`; `mkdirSync` protegido con error explicativo. Los tests de permisos se omiten en Windows; las dos ramas de ruta se probaron inyectando `canWrite` |
| 2026-10-19 | **5.2** Token enmascarado en logs | `serverhub-agent/src/agente.js`, `serverhub-agent/tests/agente.test.js` (nuevo) | agente **25 pass / 0 fail** | `agt_****abcd`. Además se eliminó el volcado completo del resultado del registro, que incluía `agentSecret`; ahora solo se registra `agentId` |
| 2026-10-19 | **5.4** Servicio systemd e instalador | `serverhub-agent/systemd/serverhub-agent.service` (nuevo), `serverhub-agent/scripts/install.sh` (nuevo), `.gitattributes` (nuevo), `serverhub-agent/tests/linux-install.test.js` (nuevo) | agente **25 pass / 0 fail** · `bash -n` OK · `--help` OK | Root por defecto porque el agente administra servicios y archivos de todo el sistema (sin sandbox de filesystem), `Restart=on-failure`, credenciales en `/var/lib/serverhub/credentials.json`, Node ≥18 obligatorio y registro opcional. **El arranque real bajo systemd debe validarse en Linux**: este entorno no tiene systemd |
| 2026-10-19 | **5.5** Node ≥18 declarado | `backend/package.json`, `frontend/package.json`, `serverhub-agent/package.json` | unit **110** · integ **282** · agente **25** | `engines.node = ">=18"` en los tres. Entorno validado con Node v24.21.0 |
| 2026-10-21 | **6.2** GitHub Actions | `.github/workflows/ci.yml` (nuevo), `backend/package.json`, `backend/tests/integration/admin-session-cleanup.job.test.js`, `README.md` | actionlint **OK** · unit **110** · lint **0 errores / 0 warnings** · build ✅ · agente **25 pass** (+2 skip) · integración **282 pass** (serie) | CI con unit, lint+build, agente e integración condicionada a `DATABASE_URL_TEST`. La integración corre en serie porque comparte base y hace limpiezas globales. Encontrado y corregido un fallo intermitente: una prueba comparaba el `deletedCount` global con sus 3 filas |
| 2026-10-21 | **6.1** Lint del frontend a cero | `frontend/src/components/dashboard/Alerts.jsx`, `StatCard.jsx`, `frontend/src/components/servers/FileManager.jsx`, `ProcessDetailsModal.jsx`, `ServiceManager.jsx`, `frontend/src/components/ui/Toast.jsx`, `frontend/src/components/ui/toastContext.js` (nuevo), `frontend/src/utils/metricLevel.js` (nuevo), `frontend/src/pages/Servers.jsx`, `Dashboard.jsx` y 10 consumidores de `useToast` | lint **0 errores / 0 warnings** (antes 7+1) · build ✅ · UI Chrome headless **10/10** | Cargas movidas dentro del efecto con cancelación; el error se aplica tras el `await` porque el `catch` puede ejecutarse sincrónicamente. `levelClass` y el contexto de toasts separados para fast refresh. UI validada de verdad: login, dashboard (alertas y métricas), alta de servidor, panel administrativo, pestañas Servicios/Archivos y toast |
| 2026-10-21 | **6.4** Documentación y limpieza final | `backend/.env.example` (nuevo), `README.md`, `ARCHITECTURE.md`, `DOCUMENTACION.md` | frontend **17 pass / 0 fail** · lint **0/0** · build ✅ · unit **110 pass** · `lint:comments` **OK** | Plantilla de entorno completa, versiones de Linux y Windows, flujos de auth/CSRF/refresh/firma y estado en memoria documentados. Corregidas limitaciones obsoletas: las migraciones y suites ya existen; `JWT_SECRET` no se valida al arrancar, pero sin él falla el login |
| 2026-10-21 | **6.5** Logger real | `backend/src/utils/logger.js` (nuevo), `backend/src/server.js`, `config/env.js`, los 4 jobs, `controllers/transfer.controller.js`, `controllers/transfer-stream.controller.js`, `services/ssh.service.js`, `services/stream-registry.service.js`, `tests/unit/utils/logger.test.js` (nuevo), `tests/unit/jobs/admin-session-cleanup.job.test.js`, `tests/integration/removed-endpoints.test.js`, `backend/.env.example`, `DOCUMENTACION.md`, `ARCHITECTURE.md` | unit 110→**116 pass / 0 fail** · integ **328 pass / 0 fail** · frontend **17 pass** · lint **0/0** · build ✅ · agente **25 pass** (+2 skip) · `lint:comments` **OK** | JSON por línea con `LOG_LEVEL` (por defecto `info`), errores normalizados y contextos circulares tolerados. `warn`/`error` a stderr. Sin dependencia de `env.js`, por lo que los fallos de configuración también quedan registrados. Arranque real con `node src/server.js` verificado: DB, servidor y limpieza emiten JSON. Test de regresión: solo `logger.js` usa `console` en `backend/src` |
| 2026-10-21 | **6.3** Tests de auth, servidores, archivos, comandos y frontend | `backend/tests/integration/server.service.test.js` (nuevo), `server-routes.test.js` (nuevo), `file-transfer.service.test.js` (nuevo), `transfer-routes.test.js` (nuevo), `command-routes.test.js` (nuevo), `command.service.test.js`, `auth.service.test.js`, `tests/helpers/database.helper.js`; `frontend/tests/utils/metricLevel.test.js` (nuevo), `tests/utils/techCatalog.test.js` (nuevo), `tests/services/apiClient.test.js` (nuevo), `frontend/package.json`, `frontend/src/config/api.js`, `frontend/src/services/apiClient.js`, `.github/workflows/ci.yml`, `README.md` | integ 282→**328 pass / 0 fail** · frontend **17 pass / 0 fail** · unit **110** · lint **0/0** · build ✅ · actionlint **OK** | 46 pruebas de integración nuevas y 17 de frontend, sin dependencias nuevas. Servidores: CRUD, propiedad, hash, auditoría, métricas, agente y clave. Archivos: ciclo completo y transferencias HTTP (POSIX/Windows). Comandos: agente firmado, lote, cierre y descarga por propietario. Auth: registro sin campos. El helper borra ya `SERVER_CREATED`/`SERVER_DELETED`, que no tienen FK. CI ejecuta `npm test` en el frontend |
| 2026-10-21 | **5.1 + 5.3** Validación real de permisos en Linux | `serverhub-agent/tests/credentials.service.test.js`, `PLAN_REMEDIACION.md` | agente **34 pass / 0 fail** en Ubuntu 24.04 LTS (WSL2) | Los 2 tests de permisos ya se ejecutan: `~/.serverhub` y `/etc/serverhub` con `700/600`, corrección de `0644` a `0600` y lectura denegada a otro usuario |
| 2026-10-21 | **5.4** systemd real y lock resistente a SIGKILL | `serverhub-agent/src/utils/lock.js`, `serverhub-agent/tests/lock.test.js` (nuevo), `serverhub-agent/tests/linux-install.test.js`, `PLAN_REMEDIACION.md` | agente **34 pass / 0 fail** (Linux) · **32 pass / 2 skip** (Windows) · systemd real | Instalación en `/opt`, servicio `enabled`, arranque tras reiniciar WSL, `SIGKILL` → `NRestarts=1` y vuelve a `active`. El lock ahora descarta un PID muerto y crea `src/runtime` si falta, en vez de bloquear el reinicio. `bash -n` usa stdin para no depender de la ruta de Git Bash/WSL |

---

## 9. Notas para quien ejecute este plan

1. **Empieza capturando el baseline** (sección 3.1) y anótalo en 3.4. Sin baseline no se puede
   cumplir el criterio 2 de la regla de completitud.
2. **Una tarea a la vez.** Las casillas son independientes; no marques varias por lote.
3. **Si un test se rompe, para.** Investiga antes de seguir. Revertir es más barato que
   diagnosticar un cambio a medias.
4. **Fase 1.0 es bloqueante.** No escribas índices sin ver la introspección real de la BD.
5. **La Fase 3 toca el agente.** Cambiar la firma rompe a los agentes antiguos. Usa el flag
   `AGENT_AUTH_MODE=legacy` y no actives `strict` hasta migrarlos.
6. **Fase 2 no rompe el módulo de sesiones administrativas**, que es la pieza mejorTesting
   del proyecto. Si un test de ese módulo falla tras el refactor de 2.1a, es una regresión.
7. **Actualiza la sección 8** al completar cada tarea.
