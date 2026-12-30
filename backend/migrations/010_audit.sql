-- Up Migration

-- Hash-chained audit trail (FR-13).
--   hash(n) = SHA-256(entry(n) + hash(n - 1)), computed by the API over a fixed
--   JSON layout of the entry with keys sorted, so the verifier can rebuild it exactly.
--   The first entry uses 64 zeros as prev_hash.
-- seq_no is NOT an identity column: a rolled-back transaction would leave a gap,
-- and the verifier would read that gap as a deleted entry. Migration 011 adds a
-- trigger that serialises inserts and requires seq_no = last + 1 and
-- prev_hash = the last entry's hash. It also blocks every UPDATE, DELETE and TRUNCATE.
-- new_values holds the full record after the change, so the verifier can also
-- confirm that each business row still matches its last audited state.
CREATE TABLE audit_log_entries (
  seq_no       bigint PRIMARY KEY CHECK (seq_no > 0),
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  actor_id     bigint REFERENCES users (id),
  action       text        NOT NULL CHECK (coalesce(length(trim(action)), 0) > 0),
  record_type  text        NOT NULL,
  record_id    text        NOT NULL,
  old_values   jsonb,
  new_values   jsonb,
  reason       text,
  prev_hash    char(64)    NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  hash         char(64)    NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX audit_log_record_idx ON audit_log_entries (record_type, record_id);
CREATE INDEX audit_log_actor_idx ON audit_log_entries (actor_id);

--Daily checkpoints (FR-15)
CREATE TABLE anchors (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  seq_no      bigint      NOT NULL UNIQUE REFERENCES audit_log_entries (seq_no),
  hash        char(64)    NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL DEFAULT now()
);

--Where each checkpoint was sent, and whether it arrived (TBD-07).
CREATE TABLE anchor_deliveries (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  anchor_id     bigint      NOT NULL REFERENCES anchors (id),
  destination   text        NOT NULL CHECK (destination IN ('b2', 'email', 'github')),
  status        text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  external_ref  text,
  attempts      integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  delivered_at  timestamptz,
  last_error    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (anchor_id, destination),
  CHECK ((status = 'delivered') = (delivered_at IS NOT NULL))
);


CREATE TABLE verification_runs (
  id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_by                   bigint      NOT NULL REFERENCES users (id),
  started_at               timestamptz NOT NULL DEFAULT now(),
  finished_at              timestamptz,
  checkpoint_anchor_id     bigint REFERENCES anchors (id),
  checkpoint_source        text,
  checked_to_seq           bigint,
  result                   text CHECK (result IN ('pass', 'fail', 'unverified')),
  first_broken_seq         bigint,
  not_yet_anchored_count   integer CHECK (not_yet_anchored_count >= 0),
  message                  text,
  CHECK ((finished_at IS NULL) = (result IS NULL)),
  CHECK (result IS DISTINCT FROM 'fail' OR first_broken_seq IS NOT NULL OR message IS NOT NULL)
);
CREATE INDEX verification_runs_started_idx ON verification_runs (started_at DESC);

-- Down Migration

DROP TABLE verification_runs;
DROP TABLE anchor_deliveries;
DROP TABLE anchors;
DROP TABLE audit_log_entries;
