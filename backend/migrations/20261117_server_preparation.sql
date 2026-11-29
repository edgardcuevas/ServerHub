-- Preparacion de un servidor Linux y estado de cada paso.
--
-- Una ejecucion agrupa la receta completa (o solo la inspeccion) y
-- guarda un paso por fila. El comando de cada paso vive en
-- agent_commands; aqui queda el estado que sobrevive si el agente
-- muere a mitad.
--
-- Idempotente: se puede aplicar mas de una vez.

BEGIN;

CREATE TABLE IF NOT EXISTS server_preparations (
    id serial PRIMARY KEY,
    server_id integer NOT NULL
        REFERENCES servers(id) ON DELETE CASCADE,
    agent_id integer NOT NULL
        REFERENCES agents(id) ON DELETE CASCADE,
    requested_by integer
        REFERENCES users(id) ON DELETE SET NULL,
    mode varchar(16) NOT NULL DEFAULT 'FULL',
    status varchar(16) NOT NULL DEFAULT 'RUNNING',
    current_step varchar(32),
    warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
    requires_reboot boolean NOT NULL DEFAULT false,
    error text,
    created_at timestamp without time zone NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    started_at timestamp without time zone,
    completed_at timestamp without time zone
);

-- Una sola ejecucion viva por servidor: el panel no puede lanzar
-- dos recetas en paralelo sobre la misma maquina.
CREATE UNIQUE INDEX IF NOT EXISTS
    idx_server_preparations_one_running
    ON server_preparations (server_id)
    WHERE status = 'RUNNING';

CREATE INDEX IF NOT EXISTS
    idx_server_preparations_server_created
    ON server_preparations (server_id, created_at DESC);

CREATE TABLE IF NOT EXISTS server_preparation_steps (
    id serial PRIMARY KEY,
    preparation_id integer NOT NULL
        REFERENCES server_preparations(id) ON DELETE CASCADE,
    step varchar(32) NOT NULL,
    position integer NOT NULL,
    status varchar(16) NOT NULL DEFAULT 'PENDING',
    command_id integer
        REFERENCES agent_commands(id) ON DELETE SET NULL,
    summary jsonb,
    warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
    requires_reboot boolean NOT NULL DEFAULT false,
    error text,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    UNIQUE (preparation_id, step)
);

CREATE INDEX IF NOT EXISTS
    idx_server_preparation_steps_position
    ON server_preparation_steps (preparation_id, position);

-- El hook de comandos busca el paso por command_id.
CREATE INDEX IF NOT EXISTS
    idx_server_preparation_steps_command
    ON server_preparation_steps (command_id)
    WHERE command_id IS NOT NULL;

COMMIT;
