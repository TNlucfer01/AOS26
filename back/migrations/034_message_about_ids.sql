-- AOS26
-- Migration 034: a message says which Assessment or Competition it is about, in its
-- own columns. Until now that was read out of period_key, the once-only key, so
-- changing how a key is written could break the family's inbox and the Reminders
-- (architecture review of 31 Dec 2026, card 7).
-- Only adds two columns and fills them in from the keys. No message is changed.
-- Needs the owner's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE notification_logs
  ADD COLUMN IF NOT EXISTS assessment_id bigint REFERENCES assessments (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS competition_id bigint REFERENCES competitions (id) ON DELETE SET NULL;

-- "assessment_sent:<assessment>:..." and "assessment_reminder:<assessment>:...".
-- Joined as text, so an odd key is left alone instead of stopping the migration.
UPDATE notification_logs n
   SET assessment_id = t.id
  FROM assessments t
 WHERE n.assessment_id IS NULL
   AND split_part(n.period_key, ':', 1) IN ('assessment_sent', 'assessment_reminder')
   AND t.id::text = split_part(n.period_key, ':', 2);

-- "comp:<competition>" and "comp:<competition>:...".
UPDATE notification_logs n
   SET competition_id = c.id
  FROM competitions c
 WHERE n.competition_id IS NULL
   AND split_part(n.period_key, ':', 1) = 'comp'
   AND c.id::text = split_part(n.period_key, ':', 2);
