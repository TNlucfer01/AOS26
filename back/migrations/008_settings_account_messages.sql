-- AOS26
-- Migration 008: Settings, My account and messages (12 Dec).
--
-- Why:
-- * Settings page: the owner switches each automatic reminder on or off.
-- * My account page: the owner's phone (WhatsApp) number.
-- * Emails and history tab: "Send message" (the owner writes a message) and
--   "Resend" on a failed message. To resend, we keep the message text, but
--   only for messages with no password in them (logins are never kept).

SET search_path TO aos26, public;

-- 1. Automatic reminders, one row each. The checker (services/reminder.service.js)
--    skips a reminder that is switched off. channels = how it goes out.
CREATE TABLE reminder_settings (
  trigger     text PRIMARY KEY
              CHECK (trigger IN ('usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired')),
  enabled     boolean NOT NULL DEFAULT true,
  channels    text[] NOT NULL DEFAULT ARRAY['email', 'whatsapp']
              CHECK (channels <@ ARRAY['email', 'whatsapp'] AND cardinality(channels) > 0),
  sort_order  smallint NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO reminder_settings (trigger, sort_order) VALUES
  ('usage_80', 1), ('usage_100', 2), ('days_7', 3), ('days_3', 4), ('days_1', 5), ('expired', 6);
CREATE TRIGGER reminder_settings_updated_at BEFORE UPDATE ON reminder_settings
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();

-- 2. The owner's WhatsApp number (My account).
ALTER TABLE owners ADD COLUMN phone text;

-- 3. Messages: a message the owner writes is a new kind ("owner_message").
ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_trigger_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_trigger_check CHECK (trigger IN (
  'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
  'manual_whatsapp', 'owner_message', 'login_details', 'competition_exam_details'));

-- The text of the message, so a failed one can be sent again. Empty for
-- logins: a password is never stored anywhere.
ALTER TABLE notification_logs ADD COLUMN body text;
-- For WhatsApp: the approved template's name and the values for its gaps.
ALTER TABLE notification_logs ADD COLUMN whatsapp_template jsonb;

-- The owner can press Resend as often as needed, so tries is no longer capped at 3.
-- (Automatic retries still stop at 3: see services/messaging.service.js.)
ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_tries_check;
ALTER TABLE notification_logs ADD CONSTRAINT notification_logs_tries_check CHECK (tries >= 0);
