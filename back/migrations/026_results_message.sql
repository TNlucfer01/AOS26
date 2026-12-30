-- AOS26
-- Migration 026 (Student app ticket #26): when a competition's results are
-- released, each paid student gets one in-app message, logged under its own
-- trigger, 'competition_results'.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details',
  'assessment_sent', 'assessment_reminder', 'promotion', 'competition_results'));
