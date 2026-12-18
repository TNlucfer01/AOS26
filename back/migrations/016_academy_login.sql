-- AOS26
-- Migration 016 (Academy app ticket #3): the academy's own login.
-- Same lockout and "log out every old session" rules as the owner login (M01):
-- * failed_logins / locked_until: 5 wrong passwords in a row pause login for
--   15 minutes (D-27).
-- * password_changed_at: set whenever the academy gets a new password (the
--   owner sends a new login, or the first payment makes one). The app's token
--   has no expiry time (AD-1), so this is what ends older sessions.
-- Existing academies get now(), which only ends tokens made before this
-- migration, and none exist yet.

SET search_path TO aos26, public;

ALTER TABLE academies ADD COLUMN IF NOT EXISTS failed_logins smallint NOT NULL DEFAULT 0;
ALTER TABLE academies ADD COLUMN IF NOT EXISTS locked_until timestamptz;
ALTER TABLE academies ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NOT NULL DEFAULT now();
