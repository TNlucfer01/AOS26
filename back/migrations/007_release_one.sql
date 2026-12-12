-- AOS26
-- Migration 007: what release 1 of the owner website needs (12 Dec plan).
--
-- 1. Levels are "Pre-level" and Level 1 to 8 (Figma). Pre-level is stored
--    as 0, so every level check becomes 0 to 8.
-- 2. Students: father's and mother's name (the old parent_name becomes
--    father_name). parent_phone stays and is shown as "Parent contact".
-- 3. Message log: which student a message was for.
-- 4. Academies: pause login, and a package to move to at the next renewal.
-- 5. Packages: more than 3 are allowed now, and a package can be retired
--    (no new academies; current ones keep it until their plan ends).
-- 6. Payments: what a payment is for (package and months, or add-on), how
--    it was paid by hand, Razorpay payment links, and pending renewals.
-- 7. Limit changes can be undone.
-- 8. Credit history keeps its rows when a student is deleted.
--
-- Run it only after a backup: it changes checks on tables with live data.

SET search_path TO aos26, public;

-- 1. Levels 0 (Pre-level) to 8 -------------------------------------------
ALTER TABLE questions DROP CONSTRAINT questions_level_check;
ALTER TABLE questions ADD CONSTRAINT questions_level_check CHECK (level BETWEEN 0 AND 8);
ALTER TABLE students DROP CONSTRAINT students_level_check;
ALTER TABLE students ADD CONSTRAINT students_level_check CHECK (level BETWEEN 0 AND 8);
ALTER TABLE assessment_questions DROP CONSTRAINT assessment_questions_level_check;
ALTER TABLE assessment_questions
  ADD CONSTRAINT assessment_questions_level_check CHECK (level BETWEEN 0 AND 8);
ALTER TABLE promotions DROP CONSTRAINT promotions_from_level_check;
ALTER TABLE promotions ADD CONSTRAINT promotions_from_level_check CHECK (from_level BETWEEN 0 AND 8);
ALTER TABLE promotions DROP CONSTRAINT promotions_to_level_check;
ALTER TABLE promotions ADD CONSTRAINT promotions_to_level_check CHECK (to_level BETWEEN 0 AND 8);
ALTER TABLE competition_levels DROP CONSTRAINT competition_levels_level_check;
ALTER TABLE competition_levels
  ADD CONSTRAINT competition_levels_level_check CHECK (level BETWEEN 0 AND 8);
ALTER TABLE competition_papers DROP CONSTRAINT competition_papers_level_check;
ALTER TABLE competition_papers
  ADD CONSTRAINT competition_papers_level_check CHECK (level BETWEEN 0 AND 8);
ALTER TABLE registrations DROP CONSTRAINT registrations_level_check;
ALTER TABLE registrations ADD CONSTRAINT registrations_level_check CHECK (level BETWEEN 0 AND 8);

-- 2. Students: both parents' names ---------------------------------------
ALTER TABLE students RENAME COLUMN parent_name TO father_name;
ALTER TABLE students ADD COLUMN mother_name text;

-- 3. Message log: the student it was for ---------------------------------
-- ON DELETE SET NULL: deleting a student keeps the record that a message
-- went out (who it went to stays in recipient).
ALTER TABLE notification_logs
  ADD COLUMN student_id bigint REFERENCES students (id) ON DELETE SET NULL;
CREATE INDEX notification_logs_student_idx ON notification_logs (student_id, created_at DESC);

-- 4. Academies: pause login, next package --------------------------------
-- A paused academy (and its students) can't log in. The plan keeps running.
ALTER TABLE academies ADD COLUMN login_paused_at timestamptz;
ALTER TABLE academies ADD COLUMN login_paused_reason text;
-- "Change package at next renewal": the renewal starts on this package.
ALTER TABLE academies ADD COLUMN next_package_id bigint REFERENCES packages (id);

-- 5. Packages: more than 3, and retiring ---------------------------------
ALTER TABLE packages DROP CONSTRAINT packages_sort_order_check;
ALTER TABLE packages ADD CONSTRAINT packages_sort_order_check CHECK (sort_order > 0);
ALTER TABLE packages ADD COLUMN retired_at timestamptz;

-- 6. Payments --------------------------------------------------------------
-- What a plan payment buys (new, renew, upgrade, downgrade) or which add-on.
ALTER TABLE payments ADD COLUMN package_id bigint REFERENCES packages (id);
ALTER TABLE payments ADD COLUMN months smallint CHECK (months IN (1, 3, 6, 12));
ALTER TABLE payments ADD COLUMN addon_id bigint REFERENCES addons (id);
-- How a payment marked by hand came in.
ALTER TABLE payments ADD COLUMN paid_by text
  CHECK (paid_by IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other'));
-- A Razorpay payment link (plink_...) the academy pays through, and its page.
ALTER TABLE payments ADD COLUMN razorpay_link_id text UNIQUE;
ALTER TABLE payments ADD COLUMN razorpay_link_url text;
-- When what it paid for was added to the academy. Set once, in the same
-- transaction, so a repeated webhook or a double click can't add it twice.
ALTER TABLE payments ADD COLUMN applied_at timestamptz;
-- Changing package straight away (price difference for the days left).
ALTER TABLE payments DROP CONSTRAINT payments_purpose_check;
ALTER TABLE payments ADD CONSTRAINT payments_purpose_check
  CHECK (purpose IN ('new', 'renew', 'upgrade', 'downgrade', 'addon', 'competition_fee'));
-- A renewal can now wait for payment (status pending). Only a PAID manual
-- payment needs its date and the owner who marked it.
ALTER TABLE payments DROP CONSTRAINT payments_check;
ALTER TABLE payments ADD CONSTRAINT payments_manual_paid_check
  CHECK (method <> 'manual' OR status <> 'paid'
         OR (paid_at IS NOT NULL AND recorded_by_owner_id IS NOT NULL));
-- A Razorpay payment has a Razorpay order or a payment link.
ALTER TABLE payments DROP CONSTRAINT payments_check1;
ALTER TABLE payments ADD CONSTRAINT payments_razorpay_ref_check
  CHECK (method <> 'razorpay' OR razorpay_order_id IS NOT NULL OR razorpay_link_id IS NOT NULL);
-- At most one plan payment waiting per academy, so a renewal can't be
-- started twice and then paid twice.
CREATE UNIQUE INDEX payments_one_pending_plan
  ON payments (academy_id)
  WHERE status = 'pending' AND purpose IN ('renew', 'upgrade', 'downgrade');
CREATE INDEX payments_created_idx ON payments (created_at DESC);

-- 7. Undo a limit change ---------------------------------------------------
-- An undo is a new change back to the old value; the first one is marked.
ALTER TABLE limit_overrides ADD COLUMN undone_at timestamptz;
ALTER TABLE limit_overrides ADD COLUMN undoes_override_id bigint REFERENCES limit_overrides (id);

-- 8. Credit history outlives a deleted student ---------------------------
-- Deleting a student deletes their attempts too, but the credits they used
-- stay used. The history row keeps the assessment and loses the attempt.
ALTER TABLE credit_history DROP CONSTRAINT credit_history_check2;
ALTER TABLE credit_history
  ADD CONSTRAINT credit_history_assessment_check CHECK (reason <> 'assessment' OR assessment_id IS NOT NULL);
ALTER TABLE credit_history DROP CONSTRAINT credit_history_attempt_id_fkey;
ALTER TABLE credit_history ADD CONSTRAINT credit_history_attempt_id_fkey
  FOREIGN KEY (attempt_id) REFERENCES attempts (id) ON DELETE SET NULL;
