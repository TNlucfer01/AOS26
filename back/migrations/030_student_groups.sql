-- AOS26
-- Migration 030 (D-95): an academy puts its students in groups, such as
-- "Saturday 4 pm", picks a group for a test and sees how each group is doing.
-- * student_groups: the academy's groups. Two in one academy can't share a name.
-- * students.group_id: the student's one group, or none. Deleting a group only
--   takes its students out of it.
-- Only adds: no row that is there now changes.
-- Needs the owner's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

CREATE TABLE IF NOT EXISTS student_groups (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id bigint NOT NULL REFERENCES academies (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS student_groups_name_unique ON student_groups (academy_id, lower(name));

ALTER TABLE students ADD COLUMN IF NOT EXISTS group_id bigint
  REFERENCES student_groups (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS students_group_idx ON students (group_id);
