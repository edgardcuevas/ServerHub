-- Alertas 2.0: umbrales por servidor, canales de notificacion,
-- cola de envios y ventanas de mantenimiento.
--
-- Idempotente: se puede aplicar mas de una vez.

BEGIN;

-- ---------------------------------------------------------------------------
-- Umbrales por servidor
--
-- Antes el limite estaba fijo en 90 en el SQL del job. Guardarlo
-- en el servidor permite ajustar cada maquina sin tocar codigo.
-- ---------------------------------------------------------------------------

ALTER TABLE servers
    ADD COLUMN IF NOT EXISTS cpu_threshold smallint NOT NULL DEFAULT 90,
    ADD COLUMN IF NOT EXISTS ram_threshold smallint NOT NULL DEFAULT 90,
    ADD COLUMN IF NOT EXISTS disk_threshold smallint NOT NULL DEFAULT 90;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'servers_thresholds_range'
    ) THEN
        ALTER TABLE servers
            ADD CONSTRAINT servers_thresholds_range
            CHECK (
                cpu_threshold BETWEEN 1 AND 100
                AND ram_threshold BETWEEN 1 AND 100
                AND disk_threshold BETWEEN 1 AND 100
            );
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Momento de resolucion de una alerta
--
-- is_resolved decia que ya no aplica, pero no cuando. El historial
-- necesita la fecha para mostrar cuanto duro el incidente.
-- ---------------------------------------------------------------------------

ALTER TABLE alerts
    ADD COLUMN IF NOT EXISTS resolved_at timestamp without time zone;

-- ---------------------------------------------------------------------------
-- Canales de notificacion
--
-- config guarda la forma propia de cada tipo:
--   email    { address }
--   webhook  { url, format, secret? }
--   telegram { botToken, chatId }
--
-- El secreto se guarda para poder firmar los envios; la API lo
-- enmascara y nunca lo devuelve completo.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS notification_channels (
    id serial PRIMARY KEY,
    user_id integer NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    type text NOT NULL
        CHECK (type IN ('email', 'webhook', 'telegram')),
    name text NOT NULL,
    config jsonb NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL
        DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notification_channels_user_id
    ON notification_channels (user_id);

-- ---------------------------------------------------------------------------
-- Outbox de notificaciones
--
-- El job de alertas solo encola. Un job aparte envia y reintenta,
-- de modo que un SMTP lento o un webhook caido no retrasan la
-- evaluacion de metricas.
--
-- UNIQUE evita duplicar el aviso si la evaluacion se repite.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS notification_outbox (
    id bigserial PRIMARY KEY,
    channel_id integer NOT NULL
        REFERENCES notification_channels(id) ON DELETE CASCADE,
    alert_id integer NOT NULL
        REFERENCES alerts(id) ON DELETE CASCADE,
    event text NOT NULL
        CHECK (event IN ('created', 'resolved')),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sent', 'failed')),
    attempts smallint NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    last_error text,
    created_at timestamptz NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    sent_at timestamptz,
    CONSTRAINT notification_outbox_unique
        UNIQUE (alert_id, channel_id, event)
);

-- El job busca pendientes vencidos por id ascendente.
CREATE INDEX IF NOT EXISTS idx_notification_outbox_pending
    ON notification_outbox (status, next_attempt_at, id);

-- ---------------------------------------------------------------------------
-- Ventanas de mantenimiento
--
-- Mientras NOW() cae dentro del rango, el servidor no genera
-- alertas nuevas. Sirve para reinicios, backups y despliegues.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS maintenance_windows (
    id serial PRIMARY KEY,
    server_id integer NOT NULL
        REFERENCES servers(id) ON DELETE CASCADE,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    reason text,
    created_by integer
        REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT maintenance_windows_range
        CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_maintenance_windows_server
    ON maintenance_windows (server_id, starts_at, ends_at);

COMMIT;
