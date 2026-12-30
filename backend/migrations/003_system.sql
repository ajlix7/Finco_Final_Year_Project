-- Up Migration

-- Company settings: approval thresholds A and B, VAT rate, over-budget policy,
-- detection limits and look-back windows. Values are agreed by the team
-- (TBD-01, TBD-03, TBD-06), so none are seeded here.
CREATE TABLE settings (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  value        jsonb       NOT NULL,
  description  text,
  updated_by   bigint REFERENCES users (id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Gap-free document numbers (FR-10.2), for example INV-0214 or CLM-0142.
-- next_number() locks the row until the transaction ends, so a rolled-back
-- document gives its number back and no number is skipped or reused.
-- The invoice number format is still open (TBD-03).
CREATE TABLE number_sequences (
  name        text PRIMARY KEY,
  prefix      text   NOT NULL,
  next_value  bigint NOT NULL DEFAULT 1 CHECK (next_value > 0),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO number_sequences (name, prefix) VALUES
  ('claim',            'CLM-'),
  ('cash_advance',     'ADV-'),
  ('journal_entry',    'JE-'),
  ('invoice',          'INV-'),
  ('supplier_bill',    'BILL-'),
  ('supplier_payment', 'PAY-'),
  ('customer_receipt', 'RCP-'),
  ('claimant_payment', 'CPY-');

-- Returns the next number for a sequence, for example 'CLM-0142'.
-- Pads to at least 4 digits and never truncates longer numbers.
CREATE FUNCTION next_number(seq_name text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  result text;
BEGIN
  UPDATE number_sequences
     SET next_value = next_value + 1
   WHERE name = seq_name
  RETURNING prefix || lpad((next_value - 1)::text, greatest(4, length((next_value - 1)::text)), '0')
    INTO result;
  IF result IS NULL THEN
    RAISE EXCEPTION 'Unknown number sequence: %', seq_name;
  END IF;
  RETURN result;
END;
$$;

-- Down Migration

DROP FUNCTION next_number(text);
DROP TABLE number_sequences;
DROP TABLE settings;
