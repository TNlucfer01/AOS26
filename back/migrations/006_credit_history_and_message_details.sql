-- AOS26
-- Migration 006: credit history, and who each message went to (12 Dec).
--
-- Why: the academy page gets a "Limits and usage" tab and an "Emails and
-- history" tab. Counting attempts alone can't show credits the owner adds
-- or removes by hand, and the message log didn't keep who a message went
-- to or its subject.

SET search_path TO aos26, public;

-- 1. Credit history: one row for every change to an academy's credit pool.
--
-- The balance is credits_total - credits_used on the academy. Every change
-- writes a row here in the same transaction, with the balance after it, so
-- the history always matches the pool.
--
-- Reasons:
-- * plan_grant    a plan starts or renews: +credits (with the subscription)
-- * plan_ended    leftover credits are lost when a plan ends: -leftover
-- * top_up        a top-up add-on: +extra credits (with the payment)
-- * owner_change  the owner changes the pool by hand (with the override)
-- * assessment    a student takes an assessment: -1 (with the attempt)
CREATE TABLE credit_history (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id         bigint NOT NULL REFERENCES academies (id),
  change             integer NOT NULL CHECK (change <> 0),
  reason             text NOT NULL
                     CHECK (reason IN ('plan_grant', 'plan_ended', 'top_up', 'owner_change', 'assessment')),
  balance_after      integer NOT NULL CHECK (balance_after >= 0),
  -- What the change came from. Only the one that fits the reason is filled.
  subscription_id    bigint REFERENCES subscriptions (id),
  payment_id         bigint REFERENCES payments (id),
  limit_override_id  bigint REFERENCES limit_overrides (id),
  assessment_id      bigint REFERENCES assessments (id),
  attempt_id         bigint REFERENCES attempts (id),
  -- Who made it, for changes the owner makes by hand.
  owner_id           uuid REFERENCES owners (id),
  note               text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (reason <> 'plan_grant' OR subscription_id IS NOT NULL),
  CHECK (reason <> 'owner_change' OR (owner_id IS NOT NULL AND limit_override_id IS NOT NULL)),
  CHECK (reason <> 'assessment' OR (assessment_id IS NOT NULL AND attempt_id IS NOT NULL))
);
CREATE INDEX credit_history_academy_idx ON credit_history (academy_id, created_at DESC, id DESC);
-- A student's attempt uses a credit once, never twice.
CREATE UNIQUE INDEX credit_history_attempt_once ON credit_history (attempt_id)
  WHERE attempt_id IS NOT NULL;

-- Plans already started before this table existed get their grant row.
INSERT INTO credit_history (academy_id, change, reason, balance_after, subscription_id,
                            payment_id, created_at)
SELECT s.academy_id, s.credits_granted, 'plan_grant', s.credits_granted, s.id,
       s.payment_id, s.starts_at
  FROM subscriptions s
 WHERE s.credits_granted > 0;

-- 2. Message log: who it went to and, for email, its subject.
-- recipient is the email address or the WhatsApp number it was sent to.
-- Both stay empty on rows written before this change.
ALTER TABLE notification_logs ADD COLUMN recipient text;
ALTER TABLE notification_logs ADD COLUMN subject text;
