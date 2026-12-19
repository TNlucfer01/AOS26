-- AOS26
-- Migration 018 (Academy app ticket #17): sending an assessment holds credits.
-- * assessments.credits_held: at Send, 1 credit for each student it goes to.
--   Credits left = credits_total - credits_used - the credits held by the
--   academy's running assessments, so two assessments can't spend the same
--   credits. Send locks the academy row while it counts. A held credit turns
--   into a used one when the student takes the test, and what is still held
--   comes back when the assessment closes (with the close tickets).
-- * attempts.level: the level of the paper each student got at Send, so
--   results group by it even if the student changes level later (#18).
-- * Two new message kinds for parents: assessment_sent (Send, #17) and
--   assessment_reminder (Remind, #18).
-- Needs Aathi's yes before it runs on the live database.

SET search_path TO aos26, public;

ALTER TABLE assessments
  ADD COLUMN IF NOT EXISTS credits_held integer NOT NULL DEFAULT 0 CHECK (credits_held >= 0);
CREATE INDEX IF NOT EXISTS assessments_held_idx ON assessments (academy_id) WHERE credits_held > 0;

ALTER TABLE attempts ADD COLUMN IF NOT EXISTS level smallint CHECK (level BETWEEN 0 AND 8);

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details',
  'assessment_sent', 'assessment_reminder'));
