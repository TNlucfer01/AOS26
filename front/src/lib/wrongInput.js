// AOS26: how a building block says it was given something it can't use.
// While developing (and in the tests) it throws, so a typo in a prop is seen
// the first time the page opens. On the live website it only writes to the
// browser's console and the block does the best it can: a wrong colour must
// never take the owner's page away.
export function wrongInput(message) {
  if (import.meta.env?.DEV) throw new Error(message);
  console.error(message);
}

/** Refuses props a block doesn't have, e.g. `message` on an Alert. `rest` is what is left over. */
export function noOtherProps(block, rest) {
  const names = Object.keys(rest);
  if (names.length) wrongInput(`${block} has no prop called ${names.map((n) => `"${n}"`).join(', ')}.`);
}

/** The entry for a known name; for an unknown one, `fallback`'s, after saying so. */
export function knownName(block, prop, choices, name, fallback) {
  if (Object.hasOwn(choices, name)) return choices[name];
  wrongInput(`${block}: unknown ${prop} "${name}". Use one of: ${Object.keys(choices).join(', ')}.`);
  return choices[fallback];
}
