-- Up Migration

-- Rules the database enforces itself, so a bug in the API cannot break them.
-- Needs the finco_app role from db/setup.sql.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'finco_app') THEN
    RAISE EXCEPTION 'Role finco_app does not exist. Run db/setup.sql first.';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. updated_at on every table that has the column
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = 'public' AND c.column_name = 'updated_at'
      AND tb.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t || '_set_updated_at', t);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Audit trail: append-only, gap-free and linked (FR-13, FR-14)
-- ---------------------------------------------------------------------------
CREATE FUNCTION block_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: this table is append-only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_log_entries_no_change BEFORE UPDATE OR DELETE ON audit_log_entries
  FOR EACH ROW EXECUTE FUNCTION block_change();
CREATE TRIGGER audit_log_entries_no_truncate BEFORE TRUNCATE ON audit_log_entries
  FOR EACH STATEMENT EXECUTE FUNCTION block_change();
CREATE TRIGGER anchors_no_change BEFORE UPDATE OR DELETE ON anchors
  FOR EACH ROW EXECUTE FUNCTION block_change();
CREATE TRIGGER anchors_no_truncate BEFORE TRUNCATE ON anchors
  FOR EACH STATEMENT EXECUTE FUNCTION block_change();

-- The API calls this first, inside the transaction that writes the audit entry.
-- It takes the chain lock (held until commit or rollback) and returns the last
-- entry, so the API can compute the next hash. Concurrent writers wait in line (risk R7).
CREATE FUNCTION audit_chain_head(OUT seq_no bigint, OUT hash text)
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('finco_audit_chain'));
  SELECT a.seq_no, a.hash INTO seq_no, hash
    FROM audit_log_entries a ORDER BY a.seq_no DESC LIMIT 1;
  seq_no := coalesce(seq_no, 0);
  hash := coalesce(hash, repeat('0', 64));
END;
$$;

-- Every insert must continue the chain exactly.
CREATE FUNCTION audit_chain_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  head record;
BEGIN
  SELECT * INTO head FROM audit_chain_head();
  IF NEW.seq_no <> head.seq_no + 1 THEN
    RAISE EXCEPTION 'Audit seq_no must be % (got %)', head.seq_no + 1, NEW.seq_no;
  END IF;
  IF NEW.prev_hash <> head.hash THEN
    RAISE EXCEPTION 'Audit prev_hash does not match the hash of entry %', head.seq_no;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER audit_log_entries_chain BEFORE INSERT ON audit_log_entries
  FOR EACH ROW EXECUTE FUNCTION audit_chain_check();

-- ---------------------------------------------------------------------------
-- 3. Accounting periods do not overlap
-- ---------------------------------------------------------------------------
CREATE FUNCTION accounting_periods_no_overlap() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT FROM accounting_periods p
    WHERE p.id <> NEW.id
      AND daterange(p.start_date, p.end_date, '[]') && daterange(NEW.start_date, NEW.end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'Accounting period % overlaps another period', NEW.name;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER accounting_periods_overlap BEFORE INSERT OR UPDATE ON accounting_periods
  FOR EACH ROW EXECUTE FUNCTION accounting_periods_no_overlap();

-- ---------------------------------------------------------------------------
-- 4. Journals (FR-08, FR-34, BR-10)
-- ---------------------------------------------------------------------------

-- The entry date must fall in its period, and nothing goes into a closed period.
CREATE FUNCTION journal_entries_period_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  p accounting_periods%ROWTYPE;
BEGIN
  SELECT * INTO p FROM accounting_periods WHERE id = NEW.period_id;
  IF NEW.entry_date < p.start_date OR NEW.entry_date > p.end_date THEN
    RAISE EXCEPTION 'Entry date % is outside period %', NEW.entry_date, p.name;
  END IF;
  IF p.status = 'closed' THEN
    RAISE EXCEPTION 'Period % is closed: post a correction in an open period', p.name;
  END IF;
  RETURN NEW;
END;
$$;

-- A posted or rejected entry can never change. A correction is a new reversing entry.
CREATE FUNCTION journal_entries_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('posted', 'rejected') THEN
    RAISE EXCEPTION 'Journal % is % and cannot be changed', OLD.entry_no, OLD.status;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER journal_entries_locked BEFORE UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entries_lock();
CREATE TRIGGER journal_entries_period BEFORE INSERT OR UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entries_period_check();

-- Lines can be written only while their entry is a draft.
-- So the API posts in this order: insert entry (draft), insert lines, set status.
CREATE FUNCTION journal_lines_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  st text;
BEGIN
  SELECT status INTO st FROM journal_entries
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.entry_id ELSE NEW.entry_id END;
  IF st <> 'draft' THEN
    RAISE EXCEPTION 'Journal lines can only change while the entry is a draft (entry is %)', st;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.entry_id <> OLD.entry_id THEN
    RAISE EXCEPTION 'A journal line cannot move to another entry';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER journal_lines_locked BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION journal_lines_lock();

-- At commit, an entry under review or posted must balance: at least two lines,
-- and total debits equal total credits (FR-08). Otherwise the whole transaction fails.
CREATE FUNCTION journal_entries_balance_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  dr bigint;
  cr bigint;
BEGIN
  IF NEW.status IN ('pending_review', 'posted') THEN
    SELECT count(*), coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
      INTO n, dr, cr
      FROM journal_lines WHERE entry_id = NEW.id;
    IF n < 2 OR dr <> cr OR dr = 0 THEN
      RAISE EXCEPTION 'Journal % does not balance: % lines, debits %, credits % (kobo)',
        NEW.entry_no, n, dr, cr;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER journal_entries_balanced
  AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION journal_entries_balance_check();

-- ---------------------------------------------------------------------------
-- 5. Claims: totals and retirements (FR-04.2; overspend rule decided 29 Dec 2026)
-- ---------------------------------------------------------------------------
-- Checked at commit, so the header and its lines can be written in any order.
--   - a claim has at least one line, and total_kobo = sum of its lines
--   - a retirement belongs to the advance's claimant, and
--     lines total + returned cash = advance amount
CREATE FUNCTION check_claim(p_claim_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  c expense_claims%ROWTYPE;
  a cash_advances%ROWTYPE;
  n integer;
  line_total bigint;
BEGIN
  SELECT * INTO c FROM expense_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT count(*), coalesce(sum(amount_kobo), 0) INTO n, line_total
    FROM expense_claim_lines WHERE claim_id = p_claim_id;
  IF n = 0 THEN
    RAISE EXCEPTION 'Claim % has no lines', c.ref_no;
  END IF;
  IF c.total_kobo <> line_total THEN
    RAISE EXCEPTION 'Claim % total (%) does not equal its lines (%) (kobo)', c.ref_no, c.total_kobo, line_total;
  END IF;
  IF c.claim_type = 'advance_retirement' THEN
    SELECT * INTO a FROM cash_advances WHERE id = c.advance_id;
    IF a.claimant_id <> c.claimant_id THEN
      RAISE EXCEPTION 'Claim % retires an advance that belongs to another staff member', c.ref_no;
    END IF;
    IF c.total_kobo + c.returned_cash_kobo <> a.amount_kobo THEN
      RAISE EXCEPTION 'Retirement % does not balance: spent % + returned % <> advance % (kobo). '
        'Any amount above the advance goes in a separate expense claim.',
        c.ref_no, c.total_kobo, c.returned_cash_kobo, a.amount_kobo;
    END IF;
  END IF;
END;
$$;

CREATE FUNCTION expense_claims_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM check_claim(NEW.id);
  RETURN NULL;
END;
$$;

CREATE FUNCTION expense_claim_lines_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM check_claim(OLD.claim_id);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM check_claim(NEW.claim_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER expense_claims_totals
  AFTER INSERT OR UPDATE ON expense_claims
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION expense_claims_check();
CREATE CONSTRAINT TRIGGER expense_claim_lines_totals
  AFTER INSERT OR UPDATE OR DELETE ON expense_claim_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION expense_claim_lines_check();

-- ---------------------------------------------------------------------------
-- 6. An advance is issued only to an active staff member (BR-11)
-- ---------------------------------------------------------------------------
CREATE FUNCTION cash_advances_issue_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'issued' AND (TG_OP = 'INSERT' OR OLD.status <> 'issued') THEN
    IF NOT (SELECT is_active FROM users WHERE id = NEW.claimant_id) THEN
      RAISE EXCEPTION 'Advance % cannot be issued: the staff member is inactive', NEW.ref_no;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER cash_advances_issue BEFORE INSERT OR UPDATE ON cash_advances
  FOR EACH ROW EXECUTE FUNCTION cash_advances_issue_check();

-- ---------------------------------------------------------------------------
-- 7. Separation of duties on approvals (FR-02, BR-01, BR-02, BR-03)
-- ---------------------------------------------------------------------------
--   - nobody approves a record they submitted or entered
--   - nobody acts at two levels of the same record in the same round
--   - the approver holds the role the level needs, and is active
CREATE FUNCTION approval_steps_duties_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  submitter bigint;
  approver_role text;
  approver_active boolean;
BEGIN
  IF NEW.approver_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.claim_id IS NOT NULL THEN
    SELECT claimant_id INTO submitter FROM expense_claims WHERE id = NEW.claim_id;
  ELSIF NEW.advance_id IS NOT NULL THEN
    SELECT claimant_id INTO submitter FROM cash_advances WHERE id = NEW.advance_id;
  ELSIF NEW.bill_id IS NOT NULL THEN
    SELECT created_by INTO submitter FROM supplier_bills WHERE id = NEW.bill_id;
  ELSE
    SELECT created_by INTO submitter FROM journal_entries WHERE id = NEW.journal_entry_id;
  END IF;

  IF NEW.approver_id = submitter THEN
    RAISE EXCEPTION 'A user cannot approve a record they submitted or entered (BR-01)';
  END IF;

  IF EXISTS (
    SELECT FROM approval_steps s
    WHERE s.id <> NEW.id
      AND s.round = NEW.round
      AND s.level <> NEW.level
      AND s.approver_id = NEW.approver_id
      AND s.claim_id IS NOT DISTINCT FROM NEW.claim_id
      AND s.advance_id IS NOT DISTINCT FROM NEW.advance_id
      AND s.bill_id IS NOT DISTINCT FROM NEW.bill_id
      AND s.journal_entry_id IS NOT DISTINCT FROM NEW.journal_entry_id
  ) THEN
    RAISE EXCEPTION 'A user cannot approve the same record at two levels (BR-02)';
  END IF;

  SELECT role, is_active INTO approver_role, approver_active FROM users WHERE id = NEW.approver_id;
  IF approver_role <> NEW.required_role THEN
    RAISE EXCEPTION 'This approval level needs a %, not a %', NEW.required_role, approver_role;
  END IF;
  IF NOT approver_active THEN
    RAISE EXCEPTION 'An inactive user cannot approve';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER approval_steps_duties BEFORE INSERT OR UPDATE ON approval_steps
  FOR EACH ROW EXECUTE FUNCTION approval_steps_duties_check();

-- ---------------------------------------------------------------------------
-- 8. Access rights for the API's database user
-- ---------------------------------------------------------------------------
-- SELECT, INSERT and UPDATE only: no DELETE or TRUNCATE anywhere (FR-14).
-- The audit trail and anchors are insert-only.
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO finco_app;
REVOKE UPDATE ON audit_log_entries, anchors FROM finco_app;
REVOKE ALL ON pgmigrations FROM finco_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO finco_app;
REVOKE ALL ON SEQUENCE pgmigrations_id_seq FROM finco_app;

-- Tables added by later migrations get the same rights automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO finco_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO finco_app;

-- Down Migration

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM finco_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE ON TABLES FROM finco_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM finco_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM finco_app;

DROP TRIGGER approval_steps_duties ON approval_steps;
DROP FUNCTION approval_steps_duties_check();

DROP TRIGGER cash_advances_issue ON cash_advances;
DROP FUNCTION cash_advances_issue_check();

DROP TRIGGER expense_claim_lines_totals ON expense_claim_lines;
DROP TRIGGER expense_claims_totals ON expense_claims;
DROP FUNCTION expense_claim_lines_check();
DROP FUNCTION expense_claims_check();
DROP FUNCTION check_claim(bigint);

DROP TRIGGER journal_entries_balanced ON journal_entries;
DROP FUNCTION journal_entries_balance_check();
DROP TRIGGER journal_lines_locked ON journal_lines;
DROP FUNCTION journal_lines_lock();
DROP TRIGGER journal_entries_period ON journal_entries;
DROP TRIGGER journal_entries_locked ON journal_entries;
DROP FUNCTION journal_entries_lock();
DROP FUNCTION journal_entries_period_check();

DROP TRIGGER accounting_periods_overlap ON accounting_periods;
DROP FUNCTION accounting_periods_no_overlap();

DROP TRIGGER audit_log_entries_chain ON audit_log_entries;
DROP FUNCTION audit_chain_check();
DROP FUNCTION audit_chain_head();
DROP TRIGGER anchors_no_truncate ON anchors;
DROP TRIGGER anchors_no_change ON anchors;
DROP TRIGGER audit_log_entries_no_truncate ON audit_log_entries;
DROP TRIGGER audit_log_entries_no_change ON audit_log_entries;
DROP FUNCTION block_change();

DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT event_object_table FROM information_schema.triggers
    WHERE trigger_schema = 'public' AND trigger_name LIKE '%\_set\_updated\_at'
    GROUP BY event_object_table
  LOOP
    EXECUTE format('DROP TRIGGER %I ON %I', t || '_set_updated_at', t);
  END LOOP;
END;
$$;
