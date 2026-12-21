-- AOS26
-- Migration 022 (Academy app ticket #99, AD-20): a promotion goes to the
-- family in-app ("Ravi has moved up to Level 3, the certificate is in the
-- Student app"), logged under its own trigger, 'promotion', so Messages sent
-- can show it and be searched for it.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details',
  'assessment_sent', 'assessment_reminder', 'promotion'));
