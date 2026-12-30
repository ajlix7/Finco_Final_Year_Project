-- Up Migration

-- Customers (FR-10.1). Deactivated, never deleted, so history stays visible.
CREATE TABLE customers (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text        NOT NULL CHECK (coalesce(length(trim(name)), 0) > 0),
  email       text,
  phone       text,
  address     text,
  tax_id      text,
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  bigint REFERENCES users (id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customers_name_idx ON customers (lower(name));

-- VAT invoices (FR-10.2). invoice_no comes from next_number('invoice'):
-- sequential, gap-free and never reused, even when an invoice is voided.
-- amount_paid_kobo is kept in step with receipt_allocations in the same transaction.
CREATE TABLE invoices (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_no        text        NOT NULL UNIQUE,
  customer_id       bigint      NOT NULL REFERENCES customers (id),
  issue_date        date        NOT NULL,
  due_date          date        NOT NULL,
  subtotal_kobo     bigint      NOT NULL CHECK (subtotal_kobo >= 0),
  vat_kobo          bigint      NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  total_kobo        bigint      NOT NULL CHECK (total_kobo >= 0),
  amount_paid_kobo  bigint      NOT NULL DEFAULT 0 CHECK (amount_paid_kobo >= 0),
  status            text        NOT NULL DEFAULT 'issued'
                      CHECK (status IN ('issued', 'part_paid', 'paid', 'voided')),
  entry_id          bigint UNIQUE REFERENCES journal_entries (id),
  void_reason       text,
  voided_by         bigint REFERENCES users (id),
  voided_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        bigint      NOT NULL REFERENCES users (id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date >= issue_date),
  CHECK (total_kobo = subtotal_kobo + vat_kobo),
  CHECK (amount_paid_kobo <= total_kobo),
  CHECK (status <> 'voided' OR (coalesce(length(trim(void_reason)), 0) > 0 AND voided_by IS NOT NULL AND voided_at IS NOT NULL))
);
CREATE INDEX invoices_customer_idx ON invoices (customer_id);
CREATE INDEX invoices_status_idx ON invoices (status);

-- Invoice line items. VAT rate in basis points: 750 = 7.5% (rate is TBD-03).
CREATE TABLE invoice_lines (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id         bigint        NOT NULL REFERENCES invoices (id),
  line_no            smallint      NOT NULL CHECK (line_no > 0),
  description        text          NOT NULL CHECK (coalesce(length(trim(description)), 0) > 0),
  quantity           numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_price_kobo    bigint        NOT NULL CHECK (unit_price_kobo >= 0),
  net_kobo           bigint        NOT NULL CHECK (net_kobo >= 0),
  vat_rate_bp        integer       NOT NULL DEFAULT 0 CHECK (vat_rate_bp BETWEEN 0 AND 10000),
  vat_kobo           bigint        NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  income_account_id  bigint        NOT NULL REFERENCES accounts (id),
  UNIQUE (invoice_id, line_no)
);

-- Money received from customers (FR-10.3).
CREATE TABLE customer_receipts (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no           text        NOT NULL UNIQUE,
  customer_id      bigint      NOT NULL REFERENCES customers (id),
  received_date    date        NOT NULL,
  amount_kobo      bigint      NOT NULL CHECK (amount_kobo > 0),
  method           text        NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'cheque', 'pos')),
  bank_account_id  bigint      NOT NULL REFERENCES accounts (id),
  reference        text,
  entry_id         bigint UNIQUE REFERENCES journal_entries (id),
  status           text        NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'voided')),
  void_reason      text,
  voided_by        bigint REFERENCES users (id),
  voided_at        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       bigint      NOT NULL REFERENCES users (id),
  CHECK (status <> 'voided' OR (coalesce(length(trim(void_reason)), 0) > 0 AND voided_by IS NOT NULL AND voided_at IS NOT NULL))
);
CREATE INDEX customer_receipts_customer_idx ON customer_receipts (customer_id);

-- Which invoices a receipt pays, and how much of each (FR-10.3).
CREATE TABLE receipt_allocations (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_id   bigint NOT NULL REFERENCES customer_receipts (id),
  invoice_id   bigint NOT NULL REFERENCES invoices (id),
  amount_kobo  bigint NOT NULL CHECK (amount_kobo > 0),
  UNIQUE (receipt_id, invoice_id)
);
CREATE INDEX receipt_allocations_invoice_idx ON receipt_allocations (invoice_id);

-- Down Migration

DROP TABLE receipt_allocations;
DROP TABLE customer_receipts;
DROP TABLE invoice_lines;
DROP TABLE invoices;
DROP TABLE customers;
