-- Refresh tokens rotativos de la sesion de usuario.
--
-- El token en claro no se guarda nunca: solo su HMAC-SHA-256
-- con un pepper externo (REFRESH_TOKEN_PEPPER). family_id
-- agrupa la cadena de rotaciones; si llega un token ya
-- rotado, se revoca la familia entera porque solo puede ser
-- un robo o una copia.
--
-- Idempotente: se puede aplicar mas de una vez.

BEGIN;

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id SERIAL PRIMARY KEY,
    user_id integer NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    token_hash char(64) NOT NULL,
    family_id uuid NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    revoked_at timestamp without time zone,
    created_at timestamp without time zone NOT NULL
        DEFAULT CURRENT_TIMESTAMP,
    replaced_by integer
        REFERENCES refresh_tokens(id) ON DELETE SET NULL,
    CONSTRAINT refresh_tokens_token_hash_key
        UNIQUE (token_hash)
);

-- Revocar una familia entera es la operacion critica ante
-- reutilizacion: filtra siempre por family_id.
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id
    ON refresh_tokens (family_id);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id
    ON refresh_tokens (user_id);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
    ON refresh_tokens (expires_at);

COMMIT;
