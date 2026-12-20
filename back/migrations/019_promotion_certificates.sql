-- AOS26
-- Migration 019 (Academy app ticket #21): a promotion makes a certificate.
-- * certificates.promotion_id: the Promotion a certificate is for. Until now
--   every certificate came from a competition result, so competition_attempt_id
--   was required. Now a certificate comes from exactly one of the two.
-- Needs Aathi's yes before it runs on the live database.

SET search_path TO aos26, public;

ALTER TABLE certificates ALTER COLUMN competition_attempt_id DROP NOT NULL;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS promotion_id bigint UNIQUE REFERENCES promotions (id);
ALTER TABLE certificates
  ADD CONSTRAINT certificates_one_source CHECK (num_nonnulls(competition_attempt_id, promotion_id) = 1);
