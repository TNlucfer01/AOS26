-- AOS26: store 18% GST breakdown on payments (base amount + GST = amount_paise).
-- Existing rows before this migration keep NULL so old receipts aren't altered.

SET search_path TO aos26, public;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS base_amount_paise integer CHECK (base_amount_paise >= 0),
  ADD COLUMN IF NOT EXISTS gst_paise integer CHECK (gst_paise >= 0);
