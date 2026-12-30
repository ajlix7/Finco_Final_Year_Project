-- Up Migration

-- Expense categories used on claims and budgets. The list itself is TBD-15.
CREATE TABLE expense_categories (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                text        NOT NULL CHECK (coalesce(length(trim(name)), 0) > 0),
  expense_account_id  bigint      NOT NULL REFERENCES accounts (id),
  is_active           boolean     NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          bigint REFERENCES users (id),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX expense_categories_name_key ON expense_categories (lower(name));

-- Cash advances (FR-31). Money given to staff before they spend it.
-- It is approved under the claim routing rules, issued by the bookkeeper,
-- and later retired by an advance_retirement claim (FR-04.2).
CREATE TABLE cash_advances (
  id                        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no                    text        NOT NULL UNIQUE,
  claimant_id               bigint      NOT NULL REFERENCES users (id),
  department_id             bigint      NOT NULL REFERENCES departments (id),
  amount_kobo               bigint      NOT NULL CHECK (amount_kobo > 0),
  purpose                   text        NOT NULL CHECK (coalesce(length(trim(purpose)), 0) > 0),
  expected_retirement_date  date        NOT NULL,
  status                    text        NOT NULL DEFAULT 'awaiting_approval' CHECK (status IN (
                              'awaiting_approval', 'under_investigation', 'returned', 'rejected',
                              'blocked', 'approved', 'issued', 'retired', 'voided')),
  current_level             smallint CHECK (current_level BETWEEN 1 AND 3),
  round                     smallint    NOT NULL DEFAULT 1 CHECK (round > 0),
  issue_entry_id            bigint UNIQUE REFERENCES journal_entries (id),
  issued_by                 bigint REFERENCES users (id),
  issued_at                 timestamptz,
  submitted_at              timestamptz NOT NULL DEFAULT now(),
  void_reason               text,
  voided_by                 bigint REFERENCES users (id),
  voided_at                 timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  created_by                bigint      NOT NULL REFERENCES users (id),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CHECK ((issued_at IS NULL) = (issued_by IS NULL)),
  CHECK (status NOT IN ('issued', 'retired') OR (issue_entry_id IS NOT NULL AND issued_at IS NOT NULL)),
  CHECK (status <> 'voided' OR (coalesce(length(trim(void_reason)), 0) > 0 AND voided_by IS NOT NULL AND voided_at IS NOT NULL))
);
CREATE INDEX cash_advances_claimant_idx ON cash_advances (claimant_id);
CREATE INDEX cash_advances_status_idx ON cash_advances (status);

-- Payment of approved claims to claimants, one at a time or in a batch (FR-32).
-- Each paid claim points to its payment; a claim is paid once only (BR-11).
CREATE TABLE claimant_payments (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no           text        NOT NULL UNIQUE,
  paid_date        date        NOT NULL,
  bank_account_id  bigint      NOT NULL REFERENCES accounts (id),
  total_kobo       bigint      NOT NULL CHECK (total_kobo > 0),
  entry_id         bigint UNIQUE REFERENCES journal_entries (id),
  paid_by          bigint      NOT NULL REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Expense claims: a header plus one or more lines (decided 29 Dec 2026).
--   reimbursement       staff spent their own money; exactly one line on the form
--   advance_retirement  accounts for a cash advance; one line per amount spent.
--                       lines total + returned cash must equal the advance
--                       (checked in migration 011). Spending above the advance
--                       goes in a separate reimbursement claim.
CREATE TABLE expense_claims (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no              text        NOT NULL UNIQUE,
  claim_type          text        NOT NULL CHECK (claim_type IN ('reimbursement', 'advance_retirement')),
  claimant_id         bigint      NOT NULL REFERENCES users (id),
  department_id       bigint      NOT NULL REFERENCES departments (id),
  advance_id          bigint REFERENCES cash_advances (id),
  purpose             text        NOT NULL CHECK (coalesce(length(trim(purpose)), 0) > 0),
  total_kobo          bigint      NOT NULL CHECK (total_kobo >= 0),
  returned_cash_kobo  bigint      NOT NULL DEFAULT 0 CHECK (returned_cash_kobo >= 0),
  status              text        NOT NULL DEFAULT 'awaiting_approval' CHECK (status IN (
                        'awaiting_approval', 'under_investigation', 'returned', 'rejected',
                        'blocked', 'approved', 'paid', 'voided')),
  current_level       smallint CHECK (current_level BETWEEN 1 AND 3),
  round               smallint    NOT NULL DEFAULT 1 CHECK (round > 0),
  posting_entry_id    bigint UNIQUE REFERENCES journal_entries (id),
  payment_id          bigint REFERENCES claimant_payments (id),
  submitted_at        timestamptz NOT NULL DEFAULT now(),
  void_reason         text,
  voided_by           bigint REFERENCES users (id),
  voided_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          bigint      NOT NULL REFERENCES users (id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  -- A retirement must name its advance; a reimbursement must not.
  CHECK ((claim_type = 'advance_retirement') = (advance_id IS NOT NULL)),
  -- Only a retirement can return unused cash.
  CHECK (claim_type = 'advance_retirement' OR returned_cash_kobo = 0),
  -- Only reimbursements are paid to the claimant, and only through a payment record.
  CHECK (payment_id IS NULL OR claim_type = 'reimbursement'),
  CHECK ((status = 'paid') = (payment_id IS NOT NULL)),
  CHECK (status NOT IN ('approved', 'paid') OR posting_entry_id IS NOT NULL),
  CHECK (status <> 'voided' OR (coalesce(length(trim(void_reason)), 0) > 0 AND voided_by IS NOT NULL AND voided_at IS NOT NULL))
);
CREATE INDEX expense_claims_claimant_idx ON expense_claims (claimant_id);
CREATE INDEX expense_claims_status_idx ON expense_claims (status);
CREATE INDEX expense_claims_department_idx ON expense_claims (department_id);
-- An advance has at most one live retirement. A rejected or voided one can be replaced.
CREATE UNIQUE INDEX expense_claims_one_retirement_key ON expense_claims (advance_id)
  WHERE advance_id IS NOT NULL AND status NOT IN ('rejected', 'voided');

-- One row per amount spent (FR-04.1, FR-04.2). Receipt types are from FR-30.
CREATE TABLE expense_claim_lines (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  claim_id                bigint      NOT NULL REFERENCES expense_claims (id),
  line_no                 smallint    NOT NULL CHECK (line_no > 0),
  category_id             bigint      NOT NULL REFERENCES expense_categories (id),
  amount_kobo             bigint      NOT NULL CHECK (amount_kobo > 0),
  expense_date            date        NOT NULL,
  description             text,
  -- Optional (decided 29 Dec 2026). Used by the "new vendor" detection rule.
  vendor_name             text,
  receipt_type            text        NOT NULL CHECK (receipt_type IN (
                            'pos_slip', 'till_receipt', 'handwritten', 'printed_invoice',
                            'e_receipt', 'transfer_proof', 'sms_alert', 'ticket', 'none')),
  no_receipt_declaration  text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  -- "No receipt" is allowed only with a written declaration (FR-04.1).
  CHECK (receipt_type <> 'none' OR coalesce(length(trim(no_receipt_declaration)), 0) > 0),
  UNIQUE (claim_id, line_no)
);
CREATE INDEX expense_claim_lines_category_idx ON expense_claim_lines (category_id);

-- Receipt photos and supplier bill scans. The file itself is in Backblaze B2.
-- sha256 is indexed but not unique: FR-30 flags a duplicate receipt, it does not block it.
-- bill_id gets its foreign key in migration 007, once supplier_bills exists.
CREATE TABLE attachments (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  claim_line_id  bigint REFERENCES expense_claim_lines (id),
  bill_id        bigint,
  kind           text        NOT NULL CHECK (kind IN ('receipt', 'bill_scan')),
  storage_key    text        NOT NULL UNIQUE,
  original_name  text,
  mime_type      text        NOT NULL,
  size_bytes     bigint      NOT NULL CHECK (size_bytes > 0),
  sha256         char(64)    NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- Perceptual hash for near-copy checks (FR-30, distance is TBD-13).
  phash          text,
  -- Photo metadata: a supporting reason only, never a flag on its own (FR-30).
  photo_meta     jsonb,
  uploaded_by    bigint      NOT NULL REFERENCES users (id),
  uploaded_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(claim_line_id, bill_id) = 1),
  CHECK ((kind = 'receipt') = (claim_line_id IS NOT NULL))
);
CREATE INDEX attachments_sha256_idx ON attachments (sha256);
CREATE INDEX attachments_claim_line_idx ON attachments (claim_line_id);
CREATE INDEX attachments_bill_idx ON attachments (bill_id);

-- Down Migration

DROP TABLE attachments;
DROP TABLE expense_claim_lines;
DROP TABLE expense_claims;
DROP TABLE claimant_payments;
DROP TABLE cash_advances;
DROP TABLE expense_categories;
