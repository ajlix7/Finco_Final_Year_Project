-- Up Migration

-- SCRUM-100 (NFR-05): sign-in, sessions and role checks.

-- An administrator gives new users a temporary password (SCRUM-51).
-- The user must change it before doing anything else.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

-- One sign-in is one session "family". Each refresh swaps the token for a new
-- row in the same family. The session ends 15 minutes after its last use
-- (last_used_at) or 12 hours after sign-in (session_started_at), whichever
-- comes first. A token is refused if the user's token_version has moved on.
ALTER TABLE refresh_tokens
  ADD COLUMN family_id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN session_started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN token_version      integer     NOT NULL DEFAULT 0;

CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

-- A role, active-status or password change ends every session of that user at
-- once, even if some code path forgets to do it.
CREATE FUNCTION users_bump_token_version() RETURNS trigger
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

CREATE TRIGGER users_token_version BEFORE UPDATE OF role, is_active, password_hash ON users
  FOR EACH ROW EXECUTE FUNCTION users_bump_token_version();

-- Sign-in attempts are logged here, not in the hash chain (agreed design).
-- The API can add rows but never change them.
CREATE TABLE sign_in_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  email        text        NOT NULL CHECK (length(email) <= 254),
  user_id      bigint REFERENCES users (id),
  ip           text,
  user_agent   text CHECK (length(user_agent) <= 300),
  outcome      text        NOT NULL CHECK (outcome IN ('success', 'failure', 'rate_limited'))
);

CREATE INDEX sign_in_events_user_idx ON sign_in_events (user_id, occurred_at);

-- New tables get SELECT, INSERT and UPDATE for finco_app by default (011).
REVOKE UPDATE ON sign_in_events FROM finco_app;

-- Down Migration

DROP TABLE sign_in_events;
DROP TRIGGER users_token_version ON users;
DROP FUNCTION users_bump_token_version();
DROP INDEX refresh_tokens_family_idx;
ALTER TABLE refresh_tokens
  DROP COLUMN token_version,
  DROP COLUMN session_started_at,
  DROP COLUMN family_id;
ALTER TABLE users DROP COLUMN must_change_password;
