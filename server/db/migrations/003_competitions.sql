-- AOS26
-- Migration 003: competitions (M10, release 1 by D-51).
-- Competitions never count against plan limits (D-54).

SET search_path TO aos26, public;

CREATE TABLE competitions (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_code           text NOT NULL UNIQUE,
  name                  text NOT NULL,
  description           text,
  exam_opens_at         timestamptz NOT NULL,
  exam_closes_at        timestamptz NOT NULL,
  time_limit_minutes    smallint NOT NULL CHECK (time_limit_minutes > 0),
  seats                 integer NOT NULL CHECK (seats > 0),
  fee_per_student_paise integer NOT NULL DEFAULT 0 CHECK (fee_per_student_paise >= 0),  -- ₹0 counts as paid
  results_release_at    timestamptz,
  results_released_at   timestamptz,
  status                text NOT NULL DEFAULT 'draft' CHECK (status IN (
                          'draft', 'registration_open', 'exam_live', 'marked', 'results_released')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (exam_closes_at > exam_opens_at)
);
CREATE INDEX competitions_status_idx ON competitions (status, exam_opens_at);

-- Which levels a competition has, and how many questions each level gets.
CREATE TABLE competition_levels (
  competition_id  bigint NOT NULL REFERENCES competitions (id),
  level           smallint NOT NULL CHECK (level BETWEEN 1 AND 9),
  question_count  smallint NOT NULL CHECK (question_count > 0),
  PRIMARY KEY (competition_id, level)
);

-- A COPY of the questions, made when registration opens. Fixed forever (D-57).
CREATE TABLE competition_papers (
  id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  competition_id           bigint NOT NULL REFERENCES competitions (id),
  level                    smallint NOT NULL CHECK (level BETWEEN 1 AND 9),
  position                 smallint NOT NULL CHECK (position > 0),
  type                     text NOT NULL CHECK (type IN ('add_sub', 'multiply', 'divide')),
  numbers                  integer[] NOT NULL,
  answer                   numeric(14, 4) NOT NULL,
  copied_from_question_id  bigint REFERENCES questions (id) ON DELETE SET NULL,
  UNIQUE (competition_id, level, position)
);

-- A student entered by their academy. Unpaid ones are deleted when the exam
-- opens, with no message (D-53, D-56).
CREATE TABLE registrations (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  competition_id    bigint NOT NULL REFERENCES competitions (id),
  student_id        bigint NOT NULL REFERENCES students (id),
  academy_id        bigint NOT NULL REFERENCES academies (id),
  level             smallint NOT NULL CHECK (level BETWEEN 1 AND 9),
  paid              boolean NOT NULL DEFAULT false,
  payment_id        bigint REFERENCES payments (id),
  exam_access_code  text,   -- how students enter is still open (OQ-5, D-52)
  registered_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_id, student_id)
);
CREATE INDEX registrations_academy_idx ON registrations (competition_id, academy_id);

CREATE TABLE competition_attempts (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  registration_id     bigint NOT NULL UNIQUE REFERENCES registrations (id),
  status              text NOT NULL DEFAULT 'started'
                      CHECK (status IN ('started', 'submitted', 'auto_submitted', 'marked')),
  started_at          timestamptz NOT NULL DEFAULT now(),
  submitted_at        timestamptz,
  score               integer CHECK (score >= 0),
  time_taken_seconds  integer CHECK (time_taken_seconds >= 0),
  rank_in_level       integer CHECK (rank_in_level > 0)
);

CREATE TABLE competition_answers (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  competition_attempt_id  bigint NOT NULL REFERENCES competition_attempts (id),
  competition_paper_id    bigint NOT NULL REFERENCES competition_papers (id),
  answer_given            numeric(14, 4),
  is_correct              boolean,
  time_taken_ms           integer CHECK (time_taken_ms >= 0),
  answered_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_attempt_id, competition_paper_id)
);

-- Layout is a placeholder for now (D-55).
CREATE TABLE certificates (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  competition_attempt_id  bigint NOT NULL UNIQUE REFERENCES competition_attempts (id),
  file_url                text,
  created_at              timestamptz NOT NULL DEFAULT now()
);

-- Now that competitions exist, link competition-fee payments to them.
ALTER TABLE payments
  ADD CONSTRAINT payments_competition_fk FOREIGN KEY (competition_id) REFERENCES competitions (id);

CREATE TRIGGER competitions_updated_at BEFORE UPDATE ON competitions
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
