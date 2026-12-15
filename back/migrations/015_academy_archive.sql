-- AOS26
-- Migration 015 (D-77): archive an academy instead of deleting it.
-- Archiving only moves the academy to the bottom of the Academies list with
-- an Archived badge. Its logins, students, plan and payments keep working,
-- and nothing is deleted. Unarchive clears archived_at.

SET search_path TO aos26, public;

ALTER TABLE academies ADD COLUMN IF NOT EXISTS archived_at timestamptz;
