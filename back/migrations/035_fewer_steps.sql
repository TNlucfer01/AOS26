-- AOS26
-- Migration 035 (D-102, D-108): three new automatic messages.
-- * owner_morning     the Owner's one email in the morning, when something needs them
-- * assessment_ended  the academy's Phone alert when a test has ended
-- * answers_ready     the family's message when a test's right answers can be seen
-- Only adds: no row that is there now changes.
-- Needs the owner's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details',
  'assessment_sent', 'assessment_reminder', 'promotion', 'competition_results',
  'competition_opened', 'competition_unpaid', 'competition_results_academy',
  'announcement', 'owner_morning', 'assessment_ended', 'answers_ready'));

-- A message to the Owner is about no academy. The once-only index has academy_id in it,
-- and an empty one never counts as the same, so these rows have an index of their own.
CREATE UNIQUE INDEX IF NOT EXISTS notification_logs_once_no_academy
  ON notification_logs (trigger, channel, period_key)
  WHERE academy_id IS NULL AND period_key IS NOT NULL;

-- The switch on the Settings page. By email only: WhatsApp would need a template of its own.
ALTER TABLE reminder_settings DROP CONSTRAINT reminder_settings_trigger_check;
ALTER TABLE reminder_settings ADD CONSTRAINT reminder_settings_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired', 'owner_morning'));
INSERT INTO reminder_settings (trigger, channels, sort_order)
  VALUES ('owner_morning', ARRAY['email'], 7)
  ON CONFLICT (trigger) DO NOTHING;
