-- Up Migration

-- Chart of accounts (FR-03).
-- 'equity' is an ordinary account type (for example retained earnings);
-- it is not the removed equity-management feature.
CREATE TABLE accounts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        text        NOT NULL UNIQUE CHECK (coalesce(length(trim(code)), 0) > 0),
  name        text        NOT NULL CHECK (coalesce(length(trim(name)), 0) > 0),
  type        text        NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
  is_bank     boolean     NOT NULL DEFAULT false,
  -- Accounts the posting rules use automatically (SRS 5.5). At most one each.
  system_key  text UNIQUE CHECK (system_key IN (
                'staff_advances', 'reimbursement_payable', 'payables', 'receivables',
                'vat_input', 'vat_output')),
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES users (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_bank OR type = 'asset')
);

-- Accounting periods: one per month (decided 29 Dec 2026). Period close is FR-34.
CREATE TABLE accounting_periods (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             text        NOT NULL UNIQUE,
  start_date       date        NOT NULL UNIQUE,
  end_date         date        NOT NULL,
  status           text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  tb_confirmed_by  bigint REFERENCES users (id),
  tb_confirmed_at  timestamptz,
  closed_by        bigint REFERENCES users (id),
  closed_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       bigint REFERENCES users (id),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK ((tb_confirmed_by IS NULL) = (tb_confirmed_at IS NULL)),
  CHECK ((closed_by IS NULL) = (closed_at IS NULL)),
  -- A period closes only after the trial balance is confirmed (FR-34).
  CHECK (status = 'open' OR (closed_at IS NOT NULL AND tb_confirmed_at IS NOT NULL))
);

-- Journal entries.
-- status: draft          lines are being written (inside the posting transaction,
--                        or a manual journal not yet submitted)
--         pending_review a flagged manual journal waiting for the GM (FR-09)
--         posted         final; can no longer change (migration 011)
--         rejected       the GM rejected a flagged manual journal; never posts
CREATE TABLE journal_entries (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_no           text        NOT NULL UNIQUE,
  entry_date         date        NOT NULL,
  period_id          bigint      NOT NULL REFERENCES accounting_periods (id),
  source_type        text        NOT NULL CHECK (source_type IN (
                       'manual', 'expense_claim', 'cash_advance', 'claimant_payment',
                       'supplier_bill', 'supplier_payment', 'invoice', 'customer_receipt',
                       'reversal')),
  source_id          bigint,
  memo               text,
  status             text        NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'pending_review', 'posted', 'rejected')),
  -- A reversal names the entry it reverses; an entry can be reversed only once.
  reverses_entry_id  bigint UNIQUE REFERENCES journal_entries (id),
  posted_by          bigint REFERENCES users (id),
  posted_at          timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         bigint      NOT NULL REFERENCES users (id),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  -- Source documents name their record; manual journals and reversals do not.
  CHECK ((source_type IN ('manual', 'reversal')) = (source_id IS NULL)),
  CHECK ((source_type = 'reversal') = (reverses_entry_id IS NOT NULL)),
  CHECK ((status = 'posted') = (posted_at IS NOT NULL AND posted_by IS NOT NULL))
);
-- Each source document posts exactly once.
CREATE UNIQUE INDEX journal_entries_source_key ON journal_entries (source_type, source_id)
  WHERE source_id IS NOT NULL;
CREATE INDEX journal_entries_period_idx ON journal_entries (period_id);
CREATE INDEX journal_entries_date_idx ON journal_entries (entry_date);

-- Each line is a debit or a credit, never both (FR-08).
-- Balancing is checked per entry when it posts (migration 011).
CREATE TABLE journal_lines (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id       bigint   NOT NULL REFERENCES journal_entries (id),
  line_no        smallint NOT NULL CHECK (line_no > 0),
  account_id     bigint   NOT NULL REFERENCES accounts (id),
  department_id  bigint REFERENCES departments (id),
  description    text,
  debit_kobo     bigint   NOT NULL DEFAULT 0 CHECK (debit_kobo >= 0),
  credit_kobo    bigint   NOT NULL DEFAULT 0 CHECK (credit_kobo >= 0),
  CHECK ((debit_kobo > 0) <> (credit_kobo > 0)),
  UNIQUE (entry_id, line_no)
);
CREATE INDEX journal_lines_account_idx ON journal_lines (account_id);

-- Down Migration

DROP TABLE journal_lines;
DROP TABLE journal_entries;
DROP TABLE accounting_periods;
DROP TABLE accounts;
