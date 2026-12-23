-- AOS26
-- Migration 025 (Student app ticket #24, SD-11): which phone holds a running
-- exam, the same as attempts.phone_key does for a test (024).
-- Empty until the student starts.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE competition_attempts ADD COLUMN phone_key text;
