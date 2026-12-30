-- Up Migration

-- Suppliers (FR-25). Deactivated, never deleted.
-- bank_details_changed_at supports FR-29.5 (payment soon after a bank change).
CREATE TABLE suppliers (
  id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                     text        NOT NULL CHECK (coalesce(length(trim(name)), 0) > 0),
  email                    text,
  phone                    text,
  address                  text,
  tax_id                   text,
  bank_name                text,
  bank_account_no          text,
  bank_details_changed_at  timestamptz,
  payment_terms_days       integer CHECK (payment_terms_days >= 0),
  is_active                boolean     NOT NULL DEFAULT true,
  created_at               timestamptz NOT NULL DEFAULT now(),
  created_by               bigint REFERENCES users (id),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suppliers_name_idx ON suppliers (lower(name));
-- FR-29.6: one bank account shared by two suppliers, or a supplier and a staff member.
CREATE INDEX suppliers_bank_account_idx ON suppliers (bank_account_no) WHERE bank_account_no IS NOT NULL;

-- Supplier bills (FR-26, FR-27.2). Approved under the claim routing rules (BR-04).
-- supplier_bill_no is indexed, not unique: FR-29.1 flags a repeated number, it does not block it.
CREATE TABLE supplier_bills (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no            text        NOT NULL UNIQUE,
  supplier_id       bigint      NOT NULL REFERENCES suppliers (id),
  supplier_bill_no  text,
  bill_date         date        NOT NULL,
  due_date          date        NOT NULL,
  subtotal_kobo     bigint      NOT NULL CHECK (subtotal_kobo >= 0),
  vat_kobo          bigint      NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  total_kobo        bigint      NOT NULL CHECK (total_kobo >= 0),
  amount_paid_kobo  bigint      NOT NULL DEFAULT 0 CHECK (amount_paid_kobo >= 0),
  is_pay_now        boolean     NOT NULL DEFAULT false,
  status            text        NOT NULL DEFAULT 'awaiting_approval' CHECK (status IN (
                      'awaiting_approval', 'under_investigation', 'returned', 'rejected',
                      'approved', 'part_paid', 'paid', 'voided')),
  current_level     smallint CHECK (current_level BETWEEN 1 AND 3),
  round             smallint    NOT NULL DEFAULT 1 CHECK (round > 0),
  entry_id          bigint UNIQUE REFERENCES journal_entries (id),
  void_reason       text,
  voided_by         bigint REFERENCES users (id),
  voided_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        bigint      NOT NULL REFERENCES users (id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date >= bill_date),
  CHECK (total_kobo = subtotal_kobo + vat_kobo),
  CHECK (amount_paid_kobo <= total_kobo),
  CHECK (status NOT IN ('approved', 'part_paid', 'paid') OR entry_id IS NOT NULL),
  CHECK (status <> 'voided' OR (coalesce(length(trim(void_reason)), 0) > 0 AND voided_by IS NOT NULL AND voided_at IS NOT NULL))
);
CREATE INDEX supplier_bills_supplier_no_idx ON supplier_bills (supplier_id, supplier_bill_no);
CREATE INDEX supplier_bills_status_idx ON supplier_bills (status);

ALTER TABLE attachments
  ADD CONSTRAINT attachments_bill_id_fkey FOREIGN KEY (bill_id) REFERENCES supplier_bills (id);

-- Bill line items with VAT (FR-26). VAT rate in basis points: 750 = 7.5%.
CREATE TABLE supplier_bill_lines (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bill_id             bigint   NOT NULL REFERENCES supplier_bills (id),
  line_no             smallint NOT NULL CHECK (line_no > 0),
  description         text     NOT NULL CHECK (coalesce(length(trim(description)), 0) > 0),
  expense_account_id  bigint   NOT NULL REFERENCES accounts (id),
  department_id       bigint REFERENCES departments (id),
  net_kobo            bigint   NOT NULL CHECK (net_kobo >= 0),
  vat_rate_bp         integer  NOT NULL DEFAULT 0 CHECK (vat_rate_bp BETWEEN 0 AND 10000),
  vat_kobo            bigint   NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  UNIQUE (bill_id, line_no)
);

-- Payments to suppliers, full or part (FR-27.1).
-- A payment may have no allocation rows: FR-29.4 flags an unlinked payment, it does not refuse it.
CREATE TABLE supplier_payments (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_no           text        NOT NULL UNIQUE,
  supplier_id      bigint      NOT NULL REFERENCES suppliers (id),
  paid_date        date        NOT NULL,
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
CREATE INDEX supplier_payments_supplier_idx ON supplier_payments (supplier_id);

-- Which bills a payment pays, and how much of each (FR-27.1).
CREATE TABLE payment_allocations (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_id   bigint NOT NULL REFERENCES supplier_payments (id),
  bill_id      bigint NOT NULL REFERENCES supplier_bills (id),
  amount_kobo  bigint NOT NULL CHECK (amount_kobo > 0),
  UNIQUE (payment_id, bill_id)
);
CREATE INDEX payment_allocations_bill_idx ON payment_allocations (bill_id);

-- Down Migration

DROP TABLE payment_allocations;
DROP TABLE supplier_payments;
DROP TABLE supplier_bill_lines;
ALTER TABLE attachments DROP CONSTRAINT attachments_bill_id_fkey;
DROP TABLE supplier_bills;
DROP TABLE suppliers;
