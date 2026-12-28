// AOS26: which boxes hold something typed, so closing a dialog asks first only
// when there is text to lose. A tick, a choice in a list or a search is made
// again with one press, so those don't count.
const NOT_TYPED = ['checkbox', 'radio', 'file', 'search', 'button', 'submit'];

/** @param {{ tagName: string, type?: string }} box the box an input event came from */
export function isTypedBox({ tagName, type }) {
  return tagName === 'TEXTAREA' || (tagName === 'INPUT' && !NOT_TYPED.includes(type));
}
