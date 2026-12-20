-- AOS26
-- Migration 021 (Academy app ticket #98, AD-20): in-app messages to families.
-- * notification_logs.channel: adds 'in_app'. Assessment sent and Remind now
--   go only in-app; the Student login still goes by email and WhatsApp.
-- * notification_logs.about: what a message is about (e.g. the assessment
--   name), so Messages sent can be searched by test name. Empty for older rows.
-- * inbox_entries: the family's inbox in the Student app. One entry per
--   in-app message, linked to its log row (the log stays the one record of
--   what was sent). seen_at stays empty until the Student app opens it (#86).
-- * device_tokens: each phone's Firebase Cloud Messaging token, kept with
--   the Student login. The Student app registers them (#86); until then no
--   phone gets a push and messages wait in the inbox.
-- Needs Aathi's yes before it runs on the live database.

SET search_path TO aos26, public;

ALTER TABLE notification_logs DROP CONSTRAINT notification_logs_channel_check;
ALTER TABLE notification_logs
  ADD CONSTRAINT notification_logs_channel_check CHECK (channel IN ('whatsapp', 'email', 'in_app'));

ALTER TABLE notification_logs ADD COLUMN IF NOT EXISTS about text;

CREATE TABLE IF NOT EXISTS inbox_entries (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_log_id bigint NOT NULL UNIQUE REFERENCES notification_logs (id) ON DELETE CASCADE,
  -- A deleted student takes their inbox with them (the log row stays, with
  -- student_id emptied, as before).
  student_id          bigint NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  academy_id          bigint NOT NULL REFERENCES academies (id),
  seen_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inbox_entries_student_idx ON inbox_entries (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS device_tokens (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id bigint NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  -- One phone's token belongs to one login at a time.
  token      text NOT NULL UNIQUE CHECK (length(trim(token)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS device_tokens_student_idx ON device_tokens (student_id);
