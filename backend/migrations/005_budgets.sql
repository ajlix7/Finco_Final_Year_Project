-- Up Migration

-- Budget per department, category and accounting month (FR-12; monthly decided 29 Dec 2026).
-- The over-budget policy (block or escalate to the chief executive) is a setting.
CREATE TABLE budgets (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  department_id  bigint      NOT NULL REFERENCES departments (id),
  category_id    bigint      NOT NULL REFERENCES expense_categories (id),
  period_id      bigint      NOT NULL REFERENCES accounting_periods (id),
  amount_kobo    bigint      NOT NULL CHECK (amount_kobo >= 0),
  set_by         bigint      NOT NULL REFERENCES users (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (department_id, category_id, period_id)
);
CREATE INDEX budgets_period_idx ON budgets (period_id);

-- Down Migration

DROP TABLE budgets;
