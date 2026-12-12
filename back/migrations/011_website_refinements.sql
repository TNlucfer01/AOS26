-- AOS26
-- Migration 011: Website refinements from M03-M09 audit.
--
-- 1. payments.credits_delta freezes the prorated credit change when a pending
--    package-change payment is created, so delayed payment grants the quoted credits.
-- 2. subscription_addons.quantity tracks multiple purchases of the same add-on
--    within a single subscription.

SET search_path TO aos26, public;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS credits_delta integer;

ALTER TABLE subscription_addons
  ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0);
