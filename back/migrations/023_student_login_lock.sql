-- AOS26
-- Migration 023 (Student app ticket #5): the student login's lock, the same
-- as the owner's (001) and the academy's (016).
-- * failed_logins / locked_until: 5 wrong passwords in a row stop login for
--   15 minutes (D-27).
-- * password_changed_at: set whenever the student gets a new login. The app's
--   token has no end date, so this is what logs out every older phone.
-- Existing students get now(), which only ends tokens made before this
-- migration. No family has the app yet.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE students ADD COLUMN IF NOT EXISTS failed_logins smallint NOT NULL DEFAULT 0;
ALTER TABLE students ADD COLUMN IF NOT EXISTS locked_until timestamptz;
ALTER TABLE students ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NOT NULL DEFAULT now();
