-- Eventos de progreso de un comando del agente.
--
-- Permite que un comando largo (preparar servidor, desplegar una
-- app) muestre su log en vivo sin esperar al resultado final.
--
-- El `seq` lo asigna el agente y es unico por comando: un reenvio
-- tras un corte de red no duplica lineas.
--
-- Idempotente: se puede aplicar mas de una vez.

BEGIN;

CREATE TABLE IF NOT EXISTS agent_command_events (
    id bigserial PRIMARY KEY,
    command_id integer NOT NULL
        REFERENCES agent_commands(id) ON DELETE CASCADE,
    seq integer NOT NULL,
    stream varchar(8) NOT NULL DEFAULT 'stdout',
    message text NOT NULL,
    created_at timestamp without time zone NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (command_id, seq)
);

-- El panel pide las lineas nuevas de un comando por seq.
CREATE INDEX IF NOT EXISTS idx_agent_command_events_command_seq
    ON agent_command_events (command_id, seq);

COMMIT;
