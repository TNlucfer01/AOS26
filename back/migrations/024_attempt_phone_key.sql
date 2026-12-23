-- AOS26
-- Migration 024 (Student app ticket #11, SD-11): which phone holds a running
-- test. Each phone makes its own random key; the phone that opened the test
-- last has its key here, and answers from any other phone are refused.
-- Empty until the student starts.
-- Needs Aathi's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE attempts ADD COLUMN phone_key text;
