-- AOS26
-- Migration 029 (server #129, Academy app #140): an academy can write one
-- announcement (a holiday, a fee reminder, an event) and send it to all its
-- families or one Level's. Each family's copy is a row of notification_logs like
-- every other message: the text (body), who it went to (student_id, and about:
-- "All families" or "Level 3"), when (created_at) and by which academy
-- (academy_id). So the only change is the new trigger, 'announcement'.
-- Only adds: no row that is there now changes.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details',
  'assessment_sent', 'assessment_reminder', 'promotion', 'competition_results',
  'competition_opened', 'competition_unpaid', 'competition_results_academy', 'announcement'));
