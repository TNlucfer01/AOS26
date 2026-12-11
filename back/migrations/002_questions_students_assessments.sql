-- AOS26
-- Migration 002: question bank (M08), students (M09) and the Academy/Student
-- app tables (assessments, attempts, answers, promotions).
-- The website only reads most of these, but the schema is shared by all 3
-- apps, so it is created now (step 9 data model).

SET search_path TO aos26, public;

-- The owner's question bank (M08). Example rows:
--   level 2, multiply, numbers {34,7},      answer 238
--   level 1, add_sub,  numbers {45,12,-8},  answer 49   (sign kept)
CREATE TABLE questions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  level       smallint NOT NULL CHECK (level BETWEEN 1 AND 9),
  type        text NOT NULL CHECK (type IN ('add_sub', 'multiply', 'divide')),
  numbers     integer[] NOT NULL CHECK (cardinality(numbers) >= 2),
  answer      numeric(14, 4) NOT NULL,   -- typed by the owner (D-37)
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX questions_level_type_idx ON questions (level, type);
-- Fast duplicate check for the "same question exists" warning.
CREATE INDEX questions_duplicate_idx ON questions (level, type, numbers);

-- Students are created only by academies (D-12). Parents use the child's
-- login (D-17). Email is not unique (A-4); roll no is unique everywhere.
CREATE TABLE students (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id      bigint NOT NULL REFERENCES academies (id),
  name            text NOT NULL,
  parent_name     text,
  parent_phone    text,
  whatsapp        text,
  email           text,
  level           smallint NOT NULL CHECK (level BETWEEN 1 AND 9),
  roll_no         text NOT NULL UNIQUE,
  login_username  text UNIQUE,
  password_hash   text,
  -- "archived" = hidden, results kept (default for OQ-2 until decided)
  status          text NOT NULL DEFAULT 'waiting_approval'
                  CHECK (status IN ('waiting_approval', 'active', 'archived')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX students_academy_idx ON students (academy_id, status);
CREATE INDEX students_name_idx ON students (lower(name));

-- An assessment an academy sends to its students. One assessment can mix
-- levels; each student gets the paper for their own level (D-47).
CREATE TABLE assessments (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id          bigint NOT NULL REFERENCES academies (id),
  public_code         text NOT NULL UNIQUE,     -- the ID people see
  name                text NOT NULL,
  levels              smallint[] NOT NULL CHECK (cardinality(levels) >= 1),
  time_limit_minutes  smallint NOT NULL CHECK (time_limit_minutes > 0),
  -- How many of each type, e.g. {"add_sub": 20, "multiply": 10, "divide": 0}
  question_counts     jsonb NOT NULL,
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'closed')),
  sent_at             timestamptz,
  closed_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assessments_academy_idx ON assessments (academy_id, created_at DESC);

-- A COPY of each question, made when the assessment is sent. Later edits or
-- deletes in the bank never change past results (D-27, D-30).
CREATE TABLE assessment_questions (
  id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assessment_id            bigint NOT NULL REFERENCES assessments (id),
  level                    smallint NOT NULL CHECK (level BETWEEN 1 AND 9),
  position                 smallint NOT NULL CHECK (position > 0),
  type                     text NOT NULL CHECK (type IN ('add_sub', 'multiply', 'divide')),
  numbers                  integer[] NOT NULL,
  answer                   numeric(14, 4) NOT NULL,
  copied_from_question_id  bigint REFERENCES questions (id) ON DELETE SET NULL,
  UNIQUE (assessment_id, level, position)
);

-- One student's go at one assessment. academy_id is repeated here so every
-- academy query can filter by it directly (multi-tenant rule).
CREATE TABLE attempts (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assessment_id       bigint NOT NULL REFERENCES assessments (id),
  student_id          bigint NOT NULL REFERENCES students (id),
  academy_id          bigint NOT NULL REFERENCES academies (id),
  status              text NOT NULL DEFAULT 'assigned'
                      CHECK (status IN ('assigned', 'started', 'submitted', 'auto_submitted')),
  started_at          timestamptz,
  submitted_at        timestamptz,
  score               integer CHECK (score >= 0),
  accuracy_percent    numeric(5, 2) CHECK (accuracy_percent BETWEEN 0 AND 100),
  time_taken_seconds  integer CHECK (time_taken_seconds >= 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, student_id)
);
CREATE INDEX attempts_student_idx ON attempts (student_id);
CREATE INDEX attempts_academy_idx ON attempts (academy_id);

-- Saved as soon as the student answers, so an internet drop loses nothing.
CREATE TABLE answers (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_id              bigint NOT NULL REFERENCES attempts (id),
  assessment_question_id  bigint NOT NULL REFERENCES assessment_questions (id),
  answer_given            numeric(14, 4),
  is_correct              boolean,
  time_taken_ms           integer CHECK (time_taken_ms >= 0),
  answered_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, assessment_question_id)
);

-- Level changes. Always done by the academy; the system never promotes (D-6).
CREATE TABLE promotions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id  bigint NOT NULL REFERENCES students (id),
  academy_id  bigint NOT NULL REFERENCES academies (id),
  from_level  smallint NOT NULL CHECK (from_level BETWEEN 1 AND 9),
  to_level    smallint NOT NULL CHECK (to_level BETWEEN 1 AND 9),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX promotions_student_idx ON promotions (student_id, created_at);

CREATE TRIGGER questions_updated_at BEFORE UPDATE ON questions
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
CREATE TRIGGER students_updated_at BEFORE UPDATE ON students
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
CREATE TRIGGER assessments_updated_at BEFORE UPDATE ON assessments
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
