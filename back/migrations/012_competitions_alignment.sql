-- AOS26
-- Migration 012 (Issue #7): Reshape competition tables for slots and per-student papers.
--
-- 1. competitions: single question_count (default 100), time_limit_minutes <= 60,
--    whole-hour same-day IST exam window, and clock timestamps
--    (registration_closed_at, marked_at).
-- 2. registrations: add slot (IST hour 0..23), drop exam_access_code.
-- 3. competition_papers: keyed per registration_id + position.
-- 4. Drop competition_levels (competitions always cover all levels 0..8).

SET search_path TO aos26, public;

DROP TABLE IF EXISTS competition_levels;

ALTER TABLE competitions
  ADD COLUMN IF NOT EXISTS question_count smallint NOT NULL DEFAULT 100 CHECK (question_count > 0),
  ADD COLUMN IF NOT EXISTS registration_closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS marked_at timestamptz;

ALTER TABLE competitions
  DROP CONSTRAINT IF EXISTS competitions_time_limit_minutes_check;

ALTER TABLE competitions
  ADD CONSTRAINT competitions_time_limit_minutes_check CHECK (time_limit_minutes BETWEEN 1 AND 60);

ALTER TABLE competitions
  DROP CONSTRAINT IF EXISTS competitions_whole_hour_same_day_check;

ALTER TABLE competitions
  ADD CONSTRAINT competitions_whole_hour_same_day_check CHECK (
    date_trunc('hour', exam_opens_at AT TIME ZONE 'Asia/Kolkata') = (exam_opens_at AT TIME ZONE 'Asia/Kolkata')
    AND date_trunc('hour', exam_closes_at AT TIME ZONE 'Asia/Kolkata') = (exam_closes_at AT TIME ZONE 'Asia/Kolkata')
    AND (exam_opens_at AT TIME ZONE 'Asia/Kolkata')::date = (exam_closes_at AT TIME ZONE 'Asia/Kolkata')::date
  );

ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS slot smallint NOT NULL DEFAULT 9 CHECK (slot BETWEEN 0 AND 23);

ALTER TABLE registrations
  DROP COLUMN IF EXISTS exam_access_code;

ALTER TABLE competition_papers
  ADD COLUMN IF NOT EXISTS registration_id bigint REFERENCES registrations (id) ON DELETE CASCADE;

ALTER TABLE competition_papers
  DROP CONSTRAINT IF EXISTS competition_papers_competition_id_level_position_key;

CREATE UNIQUE INDEX IF NOT EXISTS competition_papers_reg_pos_idx
  ON competition_papers (registration_id, position)
  WHERE registration_id IS NOT NULL;
