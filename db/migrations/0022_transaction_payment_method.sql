BEGIN;

-- How a payment was made (bank transfer, cash, ...). Optional: existing rows
-- stay NULL ("not recorded").
ALTER TABLE transactions
  ADD COLUMN payment_method text
    CHECK (payment_method IS NULL OR payment_method IN
      ('bank_transfer','cash','card','cheque','standing_order','other'));

COMMIT;
