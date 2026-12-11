-- AOS26
-- Migration 004: assessment credits instead of "assessments per month"
-- (agreed on the 11 Dec call).
--
-- How credits work:
-- * One shared pool per academy. Each student who takes an assessment uses
--   1 credit. Example: 2,000 credits, an assessment taken by 20 students
--   leaves 1,980.
-- * A package gives credits per month. A plan of N months gives N times
--   that, all at the start, in one pool. (Assumption: per month x months.)
-- * Credits last the whole plan and expire when it ends. No rollover.
-- * More credits come from a top-up add-on.

SET search_path TO aos26, public;

-- Packages: the two main limits are students and assessment credits.
ALTER TABLE packages RENAME COLUMN assessments_per_month TO credits_per_month;

-- Add-ons: a top-up gives extra credits (or extra students).
ALTER TABLE addons RENAME COLUMN extra_assessments TO extra_credits;

-- Academies: the pool for the current plan, and how much of it is used.
-- credits_used goes up by 1 for each student who takes an assessment, and
-- goes back to 0 when a new plan starts.
ALTER TABLE academies RENAME COLUMN assessments_per_month_limit TO credits_total;
ALTER TABLE academies
  ADD COLUMN credits_used integer NOT NULL DEFAULT 0 CHECK (credits_used >= 0);

-- How many credits each plan purchase gave (kept for the record).
ALTER TABLE subscriptions
  ADD COLUMN credits_granted integer NOT NULL DEFAULT 0 CHECK (credits_granted >= 0);

-- The owner can change the credit pool by hand, with a reason.
ALTER TABLE limit_overrides DROP CONSTRAINT limit_overrides_field_check;
ALTER TABLE limit_overrides
  ADD CONSTRAINT limit_overrides_field_check
  CHECK (field IN ('student_limit', 'credits_total', 'plan_ends_at'));
