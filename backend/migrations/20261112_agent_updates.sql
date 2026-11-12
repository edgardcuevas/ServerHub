-- Intentos de actualizacion remota del agente.
--
-- El comando en si vive en agent_commands. Esta tabla guarda
-- el resultado: si el agente volvio con la version nueva, si el
-- watchdog local restauro la anterior o si se agoto el plazo.
--
-- Idempotente: se puede aplicar mas de una vez.

BEGIN;

CREATE TABLE IF NOT EXISTS agent_updates (
    id serial PRIMARY KEY,
    agent_id integer NOT NULL
        REFERENCES agents(id) ON DELETE CASCADE,
    requested_by integer
        REFERENCES users(id) ON DELETE SET NULL,
    from_version varchar(32) NOT NULL,
    to_version varchar(32) NOT NULL,
    command_id integer
        REFERENCES agent_commands(id) ON DELETE SET NULL,
    status varchar(16) NOT NULL DEFAULT 'PENDING',
    error text,
    created_at timestamp without time zone NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    started_at timestamp without time zone,
    completed_at timestamp without time zone
);

-- El panel pide el ultimo intento de un agente.
CREATE INDEX IF NOT EXISTS idx_agent_updates_agent_created
    ON agent_updates (agent_id, created_at DESC);

-- El job solo mira intentos vivos.
CREATE INDEX IF NOT EXISTS idx_agent_updates_live
    ON agent_updates (status)
    WHERE status IN ('PENDING', 'INSTALLING');

COMMIT;
