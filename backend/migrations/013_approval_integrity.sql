-- Up Migration

-- One immutable routing decision per submission. A missing decision (including
-- pre-migration work in progress) must be routed again before approval.
CREATE TABLE claim_approval_routes (
  claim_id       bigint NOT NULL REFERENCES expense_claims (id),
  round          smallint NOT NULL CHECK (round > 0),
  total_kobo     bigint NOT NULL CHECK (total_kobo >= 0),
  manager_id     bigint NOT NULL REFERENCES users (id),
  over_budget    boolean NOT NULL,
  flag_ids       bigint[] NOT NULL,
  levels         smallint[] NOT NULL CHECK (levels[1] = 1 AND cardinality(levels) BETWEEN 1 AND 3),
  PRIMARY KEY (claim_id, round)
);
REVOKE UPDATE ON claim_approval_routes FROM finco_app;

-- A return releases the record for editing. Resubmission requires a fresh
-- round and fresh steps. Workflow fields (such as current_level) can advance.
CREATE FUNCTION guard_routed_claim() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'returned' AND NEW.status = 'awaiting_approval'
     AND (NEW.round <= OLD.round OR NEW.current_level IS NOT NULL) THEN
    RAISE EXCEPTION 'Resubmission requires a new approval round (FR-33)';
  END IF;
  IF (OLD.current_level IS NOT NULL AND OLD.status IN ('awaiting_approval', 'under_investigation'))
     OR OLD.status IN ('approved', 'paid') THEN
    IF (OLD.claimant_id, OLD.created_by, OLD.claim_type, OLD.department_id, OLD.advance_id,
        OLD.total_kobo, OLD.returned_cash_kobo, OLD.purpose, OLD.round)
       IS DISTINCT FROM
       (NEW.claimant_id, NEW.created_by, NEW.claim_type, NEW.department_id, NEW.advance_id,
        NEW.total_kobo, NEW.returned_cash_kobo, NEW.purpose, NEW.round)
       OR (NEW.status IN ('awaiting_approval', 'under_investigation') AND NEW.current_level IS NULL)
    THEN
      RAISE EXCEPTION 'Return the routed claim before editing it (FR-05)';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER expense_claims_route_guard BEFORE UPDATE ON expense_claims
  FOR EACH ROW EXECUTE FUNCTION guard_routed_claim();

-- Serialise changes to both old and new parents with routing and approval.
-- This also covers moving a line or a receipt away from a routed claim.
CREATE FUNCTION guard_routed_claim_detail() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parents bigint[];
  claim record;
BEGIN
  IF TG_TABLE_NAME = 'expense_claim_lines' THEN
    parents := ARRAY[OLD.claim_id, NEW.claim_id];
  ELSE
    SELECT array_agg(claim_id) INTO parents FROM expense_claim_lines
      WHERE id IN (OLD.claim_line_id, NEW.claim_line_id);
  END IF;
  FOR claim IN
    SELECT current_level, status FROM expense_claims
      WHERE id = ANY(parents) ORDER BY id FOR UPDATE
  LOOP
    IF (claim.current_level IS NOT NULL AND claim.status IN ('awaiting_approval', 'under_investigation'))
       OR claim.status IN ('approved', 'paid') THEN
      RAISE EXCEPTION 'Return the routed claim before editing it (FR-05)';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER expense_claim_lines_route_guard BEFORE INSERT OR UPDATE OR DELETE ON expense_claim_lines
  FOR EACH ROW EXECUTE FUNCTION guard_routed_claim_detail();
CREATE TRIGGER attachments_route_guard BEFORE INSERT OR UPDATE OR DELETE ON attachments
  FOR EACH ROW EXECUTE FUNCTION guard_routed_claim_detail();

-- Complement 011's per-round checks. Previous approvals stay attributable
-- even if an employee changes role between submissions.
CREATE FUNCTION guard_approval_history() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  author_id bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.decision = 'approved'
     AND (OLD.claim_id IS NOT NULL OR OLD.bill_id IS NOT NULL) THEN
    RAISE EXCEPTION 'An approved step is final (BR-02)';
  END IF;
  IF NEW.approver_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.claim_id IS NOT NULL THEN
    SELECT created_by INTO author_id FROM expense_claims WHERE id = NEW.claim_id FOR UPDATE;
  ELSIF NEW.bill_id IS NOT NULL THEN
    SELECT created_by INTO author_id FROM supplier_bills WHERE id = NEW.bill_id FOR UPDATE;
  ELSE
    RETURN NEW;
  END IF;
  IF NEW.approver_id = author_id THEN
    RAISE EXCEPTION 'A user cannot approve a record they entered (BR-01)';
  END IF;
  IF EXISTS (
    SELECT 1 FROM approval_steps s
    WHERE s.id <> NEW.id AND s.decision = 'approved'
      AND s.approver_id = NEW.approver_id AND s.level <> NEW.level
      AND (s.claim_id = NEW.claim_id OR s.bill_id = NEW.bill_id)
  ) THEN
    RAISE EXCEPTION 'A user cannot approve a record at two levels across rounds (BR-02)';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER approval_steps_history BEFORE INSERT OR UPDATE ON approval_steps
  FOR EACH ROW EXECUTE FUNCTION guard_approval_history();

-- Down Migration

DROP TRIGGER approval_steps_history ON approval_steps;
DROP FUNCTION guard_approval_history();
DROP TRIGGER attachments_route_guard ON attachments;
DROP TRIGGER expense_claim_lines_route_guard ON expense_claim_lines;
DROP FUNCTION guard_routed_claim_detail();
DROP TRIGGER expense_claims_route_guard ON expense_claims;
DROP FUNCTION guard_routed_claim();
DROP TABLE claim_approval_routes;
