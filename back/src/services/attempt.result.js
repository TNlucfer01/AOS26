// AOS26: one Attempt's result, worked out in one place (D-82), as SQL for the
// stores. The owner website, the Academy app's results, Home and Promote all
// ask here, so the same attempt never shows two different marks.
//
// `at` and `s` are the aliases of attempts and students in the caller's query.

/**
 * The Level of the paper the student sat (D-83). Attempts from before migration
 * 018 didn't keep it, so for those it is worked out from the Level history: the
 * Level after the last move before the test; or, when every move came later,
 * the Level before the first one; or the Level now, for a student never moved.
 */
export function levelSatSql(at, s) {
  const taken = `coalesce(${at}.submitted_at, ${at}.started_at, ${at}.created_at)`;
  const moves = `FROM promotions moved WHERE moved.student_id = ${at}.student_id`;
  return `coalesce(
    ${at}.level,
    (SELECT moved.to_level ${moves} AND moved.created_at <= ${taken}
      ORDER BY moved.created_at DESC, moved.id DESC LIMIT 1),
    (SELECT moved.from_level ${moves} ORDER BY moved.created_at, moved.id LIMIT 1),
    ${s}.level)`;
}

const QUESTION_COUNTS_SUM = (assessmentId) => `
  (SELECT sum(v.value::int)::int FROM assessments pt, jsonb_each_text(pt.question_counts) v
    WHERE pt.id = ${assessmentId})`;

/**
 * What the attempt is marked out of: the questions on the student's own paper.
 * Old assessments with no saved questions use the counts they were made with.
 */
export function paperLengthSql(at, s) {
  return `coalesce(
    (SELECT nullif(count(*), 0)::int FROM assessment_questions pq
      WHERE pq.assessment_id = ${at}.assessment_id AND pq.level = ${levelSatSql(at, s)}),
    ${QUESTION_COUNTS_SUM(`${at}.assessment_id`)})`;
}

/**
 * Accuracy %: right answers out of every question on the paper, skipped ones
 * too. Worked out here when the row has none (handed in by the clock before D-82).
 */
export function accuracySql(at, s) {
  return `coalesce(${at}.accuracy_percent, round(100.0 * ${at}.score / nullif(${paperLengthSql(at, s)}, 0), 2))`;
}

/** How many answers of the attempt with this id are right. */
export function rightCountSql(attemptId) {
  return `(SELECT count(*)::int FROM answers a WHERE a.attempt_id = ${attemptId} AND a.is_correct)`;
}

/** The one length every paper of assessment `t` has, or null when its levels differ. */
export function sharedPaperLengthSql(t) {
  return `(SELECT CASE WHEN count(*) = 0 THEN ${QUESTION_COUNTS_SUM(`${t}.id`)}
                       WHEN min(p.n) = max(p.n) THEN min(p.n) END
             FROM (SELECT count(*)::int AS n FROM assessment_questions
                    WHERE assessment_id = ${t}.id GROUP BY level) p)`;
}
