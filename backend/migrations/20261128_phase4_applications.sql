-- Motor de despliegue Docker: aplicaciones y artefactos por servidor.
--
-- Idempotente: puede aplicarse varias veces sobre una instalacion existente.

BEGIN;

CREATE TABLE IF NOT EXISTS applications (
    id serial PRIMARY KEY,
    server_id integer NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    agent_id integer NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    name varchar(100) NOT NULL,
    source_type varchar(16) NOT NULL DEFAULT 'IMAGE',
    source text NOT NULL,
    branch varchar(200),
    image varchar(300),
    internal_port integer,
    status varchar(16) NOT NULL DEFAULT 'CREATED',
    restart_policy varchar(32) NOT NULL DEFAULT 'unless-stopped',
    cpu_limit varchar(32),
    memory_limit varchar(32),
    healthcheck text,
    container_name varchar(200),
    previous_container_name varchar(200),
    created_by integer REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (server_id, name)
);

CREATE TABLE IF NOT EXISTS deployments (
    id serial PRIMARY KEY,
    application_id integer NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    command_id integer REFERENCES agent_commands(id) ON DELETE SET NULL,
    status varchar(16) NOT NULL DEFAULT 'PENDING',
    source_type varchar(16) NOT NULL,
    source text NOT NULL,
    image varchar(300),
    container_name varchar(200),
    previous_container_name varchar(200),
    log text,
    error text,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_deployments_application_created
    ON deployments(application_id, created_at DESC);

CREATE TABLE IF NOT EXISTS env_vars (
    id serial PRIMARY KEY,
    application_id integer NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    key varchar(200) NOT NULL,
    encrypted_value text NOT NULL,
    iv text NOT NULL,
    auth_tag text,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (application_id, key)
);

CREATE TABLE IF NOT EXISTS app_domains (
    id serial PRIMARY KEY,
    application_id integer NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    domain varchar(253) NOT NULL,
    status varchar(16) NOT NULL DEFAULT 'PENDING',
    tls_status varchar(16) NOT NULL DEFAULT 'PENDING',
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (application_id, domain)
);

CREATE TABLE IF NOT EXISTS app_volumes (
    id serial PRIMARY KEY,
    application_id integer NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    host_path varchar(500),
    volume_name varchar(200),
    container_path varchar(500) NOT NULL,
    read_only boolean NOT NULL DEFAULT false,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (application_id, container_path)
);

COMMIT;
