-- AOS26
-- Migration 005: remember who made each assessment (11 Dec call).
--
-- Stored now, not shown yet: the owner wants it later for a Reports tab
-- with each academy's assessment reports. The academy app fills it with the
-- login that created the assessment, so it still works if academies get
-- separate teacher logins later.
--
-- Already stored for the per-student results view (version 2): each answer
-- given, whether it was right and the time per question (answers table,
-- migration 002). Nothing more is needed for that now.

SET search_path TO aos26, public;

ALTER TABLE assessments ADD COLUMN created_by text;
