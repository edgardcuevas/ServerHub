BEGIN;

CREATE TABLE IF NOT EXISTS managed_databases (
    id serial PRIMARY KEY,
    server_id integer NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    agent_id integer NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    name varchar(100) NOT NULL,
    engine varchar(16) NOT NULL DEFAULT 'POSTGRESQL',
    version varchar(8) NOT NULL,
    database_name varchar(63) NOT NULL,
    database_user varchar(63) NOT NULL,
    encrypted_password text NOT NULL,
    password_iv text NOT NULL,
    password_auth_tag text NOT NULL,
    memory_limit varchar(16) NOT NULL,
    container_name varchar(200) NOT NULL,
    network_name varchar(200) NOT NULL,
    volume_name varchar(200) NOT NULL,
    status varchar(16) NOT NULL DEFAULT 'PROVISIONING',
    created_by integer REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (server_id, name),
    UNIQUE (container_name),
    UNIQUE (network_name),
    UNIQUE (volume_name),
    CHECK (engine = 'POSTGRESQL'),
    CHECK (status IN (
        'PROVISIONING',
        'RUNNING',
        'STOPPING',
        'STOPPED',
        'FAILED',
        'DELETING'
    ))
);

CREATE TABLE IF NOT EXISTS managed_database_backups (
    id serial PRIMARY KEY,
    managed_database_id integer NOT NULL
        REFERENCES managed_databases(id) ON DELETE CASCADE,
    file_name varchar(255) NOT NULL,
    file_path varchar(500) NOT NULL,
    size_bytes bigint,
    status varchar(16) NOT NULL DEFAULT 'RUNNING',
    error text,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at timestamp without time zone,
    CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_managed_databases_server
    ON managed_databases(server_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_managed_database_backups_database
    ON managed_database_backups(managed_database_id, created_at DESC);

CREATE TABLE IF NOT EXISTS managed_database_app_access (
    managed_database_id integer NOT NULL
        REFERENCES managed_databases(id) ON DELETE CASCADE,
    application_id integer NOT NULL
        REFERENCES applications(id) ON DELETE CASCADE,
    status varchar(16) NOT NULL DEFAULT 'CONNECTING',
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    connected_at timestamp without time zone,
    PRIMARY KEY (managed_database_id, application_id),
    CHECK (status IN ('CONNECTING', 'CONNECTED', 'DISCONNECTING'))
);

COMMIT;
