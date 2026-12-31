// AOS26: which questions the Student answers page shows, and which it marks slow.

/** The filter tabs, with how many questions each one has. */
export function answerTabs(questions) {
  const count = (result) => questions.filter((q) => q.result === result).length;
  return [
    { id: 'all', label: `All ${questions.length}` },
    { id: 'right', label: `Right ${count('right')}` },
    { id: 'wrong', label: `Wrong ${count('wrong')}` },
    { id: 'skipped', label: `Skipped ${count('skipped')}` },
  ];
}

/** Positions of the 3 slowest questions, as in the Academy app; on a tie the earlier one wins. */
export function slowPositions(questions) {
  return questions
    .filter((q) => q.timeTakenMs > 0)
    .sort((a, b) => b.timeTakenMs - a.timeTakenMs || a.position - b.position)
    .slice(0, 3)
    .map((q) => q.position);
}
