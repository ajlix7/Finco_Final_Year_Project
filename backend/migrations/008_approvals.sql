-- Up Migration

-- One row per approval level per round, for claims, advances, supplier bills
-- and flagged manual journals.
--   level 1 line manager, level 2 general manager, level 3 chief executive (BR-03).
--   round goes up each time a returned record is resubmitted; approval restarts
--   at level 1 and earlier rounds stay as history (FR-33).
--   info_requested is "under investigation": the approver asks the claimant a
--   question (reason) and the claimant answers (claimant_reply) (FR-06).
-- Separation of duties (BR-01, BR-02) is enforced by a trigger in migration 011.
CREATE TABLE approval_steps (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  claim_id          bigint REFERENCES expense_claims (id),
  advance_id        bigint REFERENCES cash_advances (id),
  bill_id           bigint REFERENCES supplier_bills (id),
  journal_entry_id  bigint REFERENCES journal_entries (id),
  round             smallint    NOT NULL DEFAULT 1 CHECK (round > 0),
  level             smallint    NOT NULL CHECK (level BETWEEN 1 AND 3),
  required_role     text        NOT NULL CHECK (required_role IN (
                      'line_manager', 'general_manager', 'chief_executive')),
  approver_id       bigint REFERENCES users (id),
  decision          text        NOT NULL DEFAULT 'pending' CHECK (decision IN (
                      'pending', 'approved', 'rejected', 'returned', 'info_requested')),
  -- Required for reject, return and info request (FR-33, FR-06).
  reason            text,
  -- Required when approving a flagged record (FR-19). Also written to the audit trail.
  override_reason   text,
  claimant_reply    text,
  replied_at        timestamptz,
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(claim_id, advance_id, bill_id, journal_entry_id) = 1),
  CHECK (decision = 'pending' OR (approver_id IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (decision NOT IN ('rejected', 'returned', 'info_requested') OR coalesce(length(trim(reason)), 0) > 0),
  CHECK ((claimant_reply IS NULL) = (replied_at IS NULL))
);
CREATE UNIQUE INDEX approval_steps_claim_key   ON approval_steps (claim_id, round, level)         WHERE claim_id IS NOT NULL;
CREATE UNIQUE INDEX approval_steps_advance_key ON approval_steps (advance_id, round, level)       WHERE advance_id IS NOT NULL;
CREATE UNIQUE INDEX approval_steps_bill_key    ON approval_steps (bill_id, round, level)          WHERE bill_id IS NOT NULL;
CREATE UNIQUE INDEX approval_steps_journal_key ON approval_steps (journal_entry_id, round, level) WHERE journal_entry_id IS NOT NULL;
-- An approver's queue.
CREATE INDEX approval_steps_queue_idx ON approval_steps (approver_id, decision);

-- Down Migration

DROP TABLE approval_steps;
