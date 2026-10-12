-- Almacenamiento no reutilizable del token de sesion
-- administrativa.
--
-- Contexto
--
-- admin_sessions.token guardaba la credencial en claro. Un
-- volcado de la base, un respaldo o una lectura de la tabla
-- entregaban un valor que sigue sirviendo para autenticarse
-- hasta que caduca la sesion.
--
-- Aqui la credencial se sustituye por un HMAC-SHA-256 del
-- token con un pepper que vive fuera de la base. La columna
-- se llama token_hash y la antigua token desaparece: reutilizar
-- el nombre token para guardar un hash seria una trampa para
-- quien mantenga el sistema dentro de seis meses.
--
-- Execution
--
--   psql -v ON_ERROR_STOP=1 -X -f <este archivo>
--
-- Debe aplicarse sobre una copia verificada de los datos.
--
-- Preflight
--
-- La tabla debe estar VACIA. Con filas, la migracion aborta en
-- vez de convertir tokens existentes. Es deliberado: leer el
-- token en claro para hashearlo exigiria una herramienta que
-- exponga la credencial en memoria, en un volcado intermedio
-- y en la transaccion, para un resultado que aqui no aplica.
-- Con cero filas no hay nada que preservar, y la politica de
-- una sesion por usuario y servidor hace que el coste de
-- invalidarlas sea un unico desbloqueo.
--
-- Nota sobre idempotencia
--
-- NO es idempotente, igual que la migracion anterior. Una
-- segunda ejecucion falla al no existir la columna token. Una
-- clausula condicional silenciosa convertiria un estado
-- inesperado en un exito aparente.

BEGIN;

-- Aborta si hay cualquier sesion, sin decir cuantas ni cuales.
-- raise_exception no admite una clausula IF dentro de BEGIN
-- con salida codificada, asi que el guardia se resuelve con
-- un DO que lanza y un SELECT que fuerza el error.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM admin_sessions
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = 'check_violation',
            MESSAGE = 'migracion abortada: admin_sessions no esta vacia',
            HINT = 'eliminar o archivar las sesiones administrativas antes de migrar';
    END IF;
END
$$;

-- El orden importa: la columna nueva nace vacia y sin
-- restriccion, y el NOT NULL se establece DESPUES de
-- comprobar que la tabla sigue vacia. Evita cualquier valor
-- predeterminado temporal, que dejaria un hash ficticio en el
-- esquema.
ALTER TABLE admin_sessions
    ADD COLUMN token_hash char(64);

ALTER TABLE admin_sessions
    DROP CONSTRAINT admin_sessions_token_key;

ALTER TABLE admin_sessions
    DROP COLUMN token;

-- La tabla vacia es la unica que permite pasar de NULL a
-- NOT NULL sin escribir valores inventados.
ALTER TABLE admin_sessions
    ALTER COLUMN token_hash
    SET NOT NULL;

ALTER TABLE admin_sessions
    ADD CONSTRAINT
        admin_sessions_token_hash_key
    UNIQUE (token_hash);

COMMIT;
