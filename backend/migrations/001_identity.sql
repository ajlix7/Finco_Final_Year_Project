-- Up Migration

-- Shared helper: keeps updated_at current on any table that has it.
-- Migration 011 attaches it to every table with an updated_at column.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TABLE departments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text        NOT NULL CHECK (coalesce(length(trim(name)), 0) > 0),
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX departments_name_key ON departments (lower(name));

-- One row per person. Every staff member signs in, so staff records live here.
-- Roles are fixed (decided 23 Dec 2026); one role per user (FR-01).
CREATE TABLE users (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email                   text        NOT NULL CHECK (position('@' IN email) > 1),
  full_name               text        NOT NULL CHECK (coalesce(length(trim(full_name)), 0) > 0),
  password_hash           text        NOT NULL,
  role                    text        NOT NULL CHECK (role IN (
                            'claimant', 'line_manager', 'general_manager', 'chief_executive',
                            'bookkeeper', 'administrator', 'verifier')),
  department_id           bigint REFERENCES departments (id),
  line_manager_id         bigint REFERENCES users (id),
  staff_no                text UNIQUE,
  -- Bank details: to pay reimbursements, and for FR-29.6
  -- (one bank account shared by a supplier and a staff member).
  bank_name               text,
  bank_account_no         text,
  bank_details_changed_at timestamptz,
  is_active               boolean     NOT NULL DEFAULT true,
  -- Raised on role change or deactivation; tokens carrying an older value are refused.
  token_version           integer     NOT NULL DEFAULT 0,
  last_login_at           timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  created_by              bigint REFERENCES users (id),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (line_manager_id IS NULL OR line_manager_id <> id)
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE INDEX users_department_idx ON users (department_id);
CREATE INDEX users_line_manager_idx ON users (line_manager_id);
CREATE INDEX users_bank_account_idx ON users (bank_account_no) WHERE bank_account_no IS NOT NULL;

ALTER TABLE departments
  ADD CONSTRAINT departments_created_by_fkey FOREIGN KEY (created_by) REFERENCES users (id);

-- JWT refresh tokens (decided 23 Dec 2026). Only a hash of each token is stored.
-- Rows are revoked, never deleted.
CREATE TABLE refresh_tokens (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         bigint      NOT NULL REFERENCES users (id),
  token_hash      text        NOT NULL UNIQUE,
  issued_at       timestamptz NOT NULL DEFAULT now(),
  last_used_at    timestamptz,
  expires_at      timestamptz NOT NULL,
  revoked_at      timestamptz,
  replaced_by_id  bigint REFERENCES refresh_tokens (id),
  CHECK (expires_at > issued_at)
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- Down Migration

DROP TABLE refresh_tokens;
ALTER TABLE departments DROP CONSTRAINT departments_created_by_fkey;
DROP TABLE users;
DROP TABLE departments;
DROP FUNCTION set_updated_at();
