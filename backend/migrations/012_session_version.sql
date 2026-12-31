-- Up Migration

-- Existing tokens have no known issue-time version and must not authenticate.
ALTER TABLE refresh_tokens ADD COLUMN token_version integer;

-- An old session must stay invalid even after the original role is restored.
CREATE FUNCTION bump_session_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
    NEW.token_version := OLD.token_version + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_session_version BEFORE UPDATE OF role, is_active, password_hash ON users
  FOR EACH ROW EXECUTE FUNCTION bump_session_version();

-- Down Migration

DROP TRIGGER users_session_version ON users;
DROP FUNCTION bump_session_version();
ALTER TABLE refresh_tokens DROP COLUMN token_version;
