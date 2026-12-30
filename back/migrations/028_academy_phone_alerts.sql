-- AOS26
-- Migration 028 (Academy app #184, #186): Phone alerts to academies.
-- * academy_phones: each phone's Firebase Cloud Messaging token, kept with the
--   Academy login. The Academy app registers them.
-- * notification_logs.channel: adds 'phone_alert'.
-- * notification_logs.trigger: registration opened, unpaid entries, and results
--   out for the academy (families keep 'competition_results').
-- Only adds: no row that is there now changes.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

CREATE TABLE IF NOT EXISTS academy_phones (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id bigint NOT NULL REFERENCES academies (id) ON DELETE CASCADE,
  -- One phone's token belongs to one academy at a time.
  token      text NOT NULL UNIQUE CHECK (length(trim(token)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS academy_phones_academy_idx ON academy_phones (academy_id);

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_channel_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_channel_check
  CHECK (channel IN ('whatsapp', 'email', 'in_app', 'phone_alert'));

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details',
  'assessment_sent', 'assessment_reminder', 'promotion', 'competition_results',
  'competition_opened', 'competition_unpaid', 'competition_results_academy'));
