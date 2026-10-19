-- Indices que faltan, deducidos de backend/scripts/db-preflight.js
-- (que se ejecuta contra la base real y muestra el plan de las
-- consultas mas caras).
--
-- QUE SE ENCONTRO
--
-- server_metrics solo tenia su clave primaria. Lo consultan tres
-- rutas calientes: el dashboard (AVG sobre toda la tabla), el
-- historial de un servidor y la ultima metrica. Con la tabla
-- pequena PostgreSQL elige un recorrido secuencial porque le
-- sale mas barato, y por eso el indice no se ve en el EXPLAIN.
-- Con la tabla grande es al reves, y ahi el recorrido secuencial
-- se lleva por delante la consulta entera.
--
-- alerts solo tenia su clave primaria, y se consulta TRES VECES
-- POR CADA MUESTRA de metricas: cpu, ram y disco. Sin indice,
-- cada muestra hace tres recorridos secuenciales.
--
-- servers se filtra por user_id en casi todas las rutas. Con
-- muchos servidores por usuario, el filtro no acorta nada.
--
-- LO QUE NO SE CREA
--
-- - file_transfers ya tiene indices en server_id, created_at,
--   expires_at y status. Crearlos otra vez seria redundante.
-- - agents ya tiene indice unico en server_id y en agent_token.
-- - registration_keys ya tiene indice unico en registration_key.
--
-- ORDEN DE LAS COLUMNAS
--
--   server_metrics   (agent_id, created_at DESC)
--                     Primero agent_id porque es lo que filtra
--                     (WHERE agent_id = ...). created_at va al
--                     final para que el ORDER BY ... LIMIT se
--                     resuelva recorriendo el indice, sin ordenar
--                     nada.
--
--   alerts   (server_id, type, is_resolved)
--                     Las tres columnas del WHERE, en ese orden.
--                     server_id primero porque es lo mas
--                     selectivo.
--
--   audit_logs    (created_at DESC)
--                     Solo se consulta por fecha.
--
--   servers        (user_id)
--                     Filtro directo.
--
-- Es idempotente: se puede aplicar mas de una vez.

CREATE INDEX IF NOT EXISTS idx_server_metrics_agent_created
    ON server_metrics (agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_alerts_server_type_resolved
    ON alerts (server_id, type, is_resolved);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
    ON audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_servers_user_id
    ON servers (user_id);