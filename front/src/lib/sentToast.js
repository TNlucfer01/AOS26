// AOS26: what the short message at the bottom says after something was sent.
// The server answers each send with { status, words }. When none of them went
// out it is a failure, so it is handed to the Toast as an error.

/**
 * @param {{ status: string, words: string }[]} sent
 * @param {string} [about] in front of the words, e.g. "Bright Abacus: "
 * @returns {string | Error}
 */
export function sentToast(sent, about = '') {
  const words = about + sent.map((s) => s.words).join(' ');
  return sent.some((s) => s.status === 'sent') ? words : new Error(words);
}
