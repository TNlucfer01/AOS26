-- AOS26
-- Migration 017 (Academy app ticket #16): assessments made in the Academy app.
-- * counts_by_level: each level in the assessment gets its own add/sub,
--   multiply and divide counts (AD-11), e.g.
--   {"2": {"add_sub": 20, "multiply": 0, "divide": 0}, "5": {"add_sub": 12, ...}}.
--   question_counts stays as it is and holds the longest paper's counts, so
--   the owner's Assessments pages keep working.
-- * ends_at: the end date and time (AD-12). Closing at the end time comes
--   with sending (#17).
-- * assessment_students: the students picked for a draft. Attempts are only
--   made at Send (#17). A deleted student leaves the draft with them.
-- Old assessments keep NULL in the new columns. Needs Aathi's yes before it
-- runs on the live database.

SET search_path TO aos26, public;

ALTER TABLE assessments ADD COLUMN IF NOT EXISTS counts_by_level jsonb;
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS ends_at timestamptz;

CREATE TABLE IF NOT EXISTS assessment_students (
  assessment_id  bigint NOT NULL REFERENCES assessments (id) ON DELETE CASCADE,
  student_id     bigint NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  academy_id     bigint NOT NULL REFERENCES academies (id),
  PRIMARY KEY (assessment_id, student_id)
);
CREATE INDEX IF NOT EXISTS assessment_students_academy_idx ON assessment_students (academy_id, assessment_id);
