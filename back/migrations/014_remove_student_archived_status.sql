-- AOS26
-- Migration 014 (Issue #37): Remove the 'archived' student status.
-- Any existing archived rows are moved to 'waiting_approval' before tightening
-- the CHECK constraint so existing databases migrate cleanly.

SET search_path TO aos26, public;

UPDATE students
   SET status = 'waiting_approval'
 WHERE status = 'archived';

ALTER TABLE students
  DROP CONSTRAINT IF EXISTS students_status_check;

ALTER TABLE students
  ADD CONSTRAINT students_status_check CHECK (status IN ('waiting_approval', 'active'));
