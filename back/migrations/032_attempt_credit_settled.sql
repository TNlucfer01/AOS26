-- AOS26
-- Migration 032: whose held credit it is, after a renewal (D-85).
-- A running Assessment keeps one number of held credits. A renewal charges them
-- to the old plan and sets it to 0; a student added afterwards holds one from the
-- new plan, and nobody could tell which student that was (review of 31 Dec 2026,
-- card 20).
-- * attempts.credit_settled: true when this student's credit was already charged
--   to a plan that has ended, so it can't come back, and isn't charged again.
-- Only adds a column. In a running Assessment that a renewal went through, the
-- students added last hold what is held now.
-- Needs the owner's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE attempts ADD COLUMN IF NOT EXISTS credit_settled boolean NOT NULL DEFAULT false;

UPDATE attempts at
   SET credit_settled = true
  FROM (SELECT x.id, row_number() OVER (PARTITION BY x.assessment_id ORDER BY x.id DESC) AS newest,
               t.credits_held
          FROM attempts x
          JOIN assessments t ON t.id = x.assessment_id AND t.status = 'sent') y
 WHERE y.id = at.id AND y.newest > y.credits_held;
