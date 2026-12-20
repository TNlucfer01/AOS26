-- AOS26
-- Migration 020 (Academy app ticket #92, AD-21, app ADR AOS26-0002): the
-- 'archived' student status comes back. Migration 014 took it out while
-- "delete vs archive" (OQ-2) was open; the answer is archive.
-- * students.status may be 'archived' again. An Archived student can't log
--   in and doesn't hold a place in the student limit.
-- * students.archived_at: when they were archived (the student page banner
--   "Archived on 20 Dec 2026"). Empty for every other status.
-- Needs Aathi's yes before it runs on the live database.

SET search_path TO aos26, public;

ALTER TABLE students
  DROP CONSTRAINT IF EXISTS students_status_check;

ALTER TABLE students
  ADD CONSTRAINT students_status_check CHECK (status IN ('waiting_approval', 'active', 'archived'));

ALTER TABLE students
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE students
  DROP CONSTRAINT IF EXISTS students_archived_at_check;

-- archived_at is set exactly when the student is archived.
ALTER TABLE students
  ADD CONSTRAINT students_archived_at_check CHECK ((status = 'archived') = (archived_at IS NOT NULL));
