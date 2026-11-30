-- Dominios de aplicaciones y deteccion de la IP publica del servidor.
--
-- Idempotente: puede aplicarse varias veces sobre una instalacion existente.

BEGIN;

ALTER TABLE agents
    ADD COLUMN IF NOT EXISTS last_seen_ip varchar(45);

ALTER TABLE servers
    ADD COLUMN IF NOT EXISTS public_ip varchar(45);

ALTER TABLE app_domains
    ADD COLUMN IF NOT EXISTS updated_at timestamp without time zone
        NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE app_domains
    ADD COLUMN IF NOT EXISTS last_error text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_domains_domain_unique
    ON app_domains (lower(domain));

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_domains_application_unique
    ON app_domains (application_id);

COMMIT;
