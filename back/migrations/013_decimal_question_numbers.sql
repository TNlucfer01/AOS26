-- AOS26
-- Migration 013: support decimal operands in questions, assessments, and competition papers.
-- Level 8 includes 6-row Decimal Add/Sub (1-2 decimal places) per Abacus_Competition_Levels_Guide.pdf.

SET search_path TO aos26, public;

ALTER TABLE questions
  ALTER COLUMN numbers TYPE numeric[] USING numbers::numeric[];

ALTER TABLE assessment_questions
  ALTER COLUMN numbers TYPE numeric[] USING numbers::numeric[];

ALTER TABLE competition_papers
  ALTER COLUMN numbers TYPE numeric[] USING numbers::numeric[];
