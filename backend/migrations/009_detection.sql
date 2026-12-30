-- Up Migration

-- Anomaly flags (FR-17 to FR-20, FR-29, FR-30). One link column per record type,
-- with exactly one filled in (decided 29 Dec 2026).
-- A flag never rejects a record on its own (BR-06).
--   source   rules, model (z-score / Isolation Forest), or both
--   reasons  up to three plain-language reasons, as a JSON array, e.g.
--            [{"text": "...", "code": "R_NEW_VENDOR", "line_no": 3}]
CREATE TABLE anomaly_flags (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  claim_id             bigint REFERENCES expense_claims (id),
  advance_id           bigint REFERENCES cash_advances (id),
  journal_entry_id     bigint REFERENCES journal_entries (id),
  bill_id              bigint REFERENCES supplier_bills (id),
  supplier_payment_id  bigint REFERENCES supplier_payments (id),
  invoice_id           bigint REFERENCES invoices (id),
  receipt_id           bigint REFERENCES customer_receipts (id),
  source               text        NOT NULL CHECK (source IN ('rules', 'model', 'both')),
  score                double precision,
  model_version        text,
  rule_codes           text[]      NOT NULL DEFAULT '{}',
  reasons              jsonb       NOT NULL DEFAULT '[]'
                         CHECK (jsonb_typeof(reasons) = 'array' AND jsonb_array_length(reasons) <= 3),
  status               text        NOT NULL DEFAULT 'open'
                         CHECK (status IN ('open', 'overridden', 'cleared')),
  overridden_by        bigint REFERENCES users (id),
  overridden_at        timestamptz,
  override_reason      text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(claim_id, advance_id, journal_entry_id, bill_id,
                      supplier_payment_id, invoice_id, receipt_id) = 1),
  CHECK (source = 'rules' OR score IS NOT NULL),
  -- An override needs a written reason (FR-19).
  CHECK (status <> 'overridden' OR (coalesce(length(trim(override_reason)), 0) > 0
                                    AND overridden_by IS NOT NULL AND overridden_at IS NOT NULL))
);
CREATE INDEX anomaly_flags_claim_idx   ON anomaly_flags (claim_id)         WHERE claim_id IS NOT NULL;
CREATE INDEX anomaly_flags_journal_idx ON anomaly_flags (journal_entry_id) WHERE journal_entry_id IS NOT NULL;
CREATE INDEX anomaly_flags_bill_idx    ON anomaly_flags (bill_id)          WHERE bill_id IS NOT NULL;
CREATE INDEX anomaly_flags_open_idx    ON anomaly_flags (status)           WHERE status = 'open';

-- Down Migration

DROP TABLE anomaly_flags;
