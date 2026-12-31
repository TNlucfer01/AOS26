// AOS26: the loading rules behind useApi, without React, so they can be tested.
//
// What is settled = the last answer that arrived: { data, dataKey, error, key,
// attempt }. `key` is the address it was for, `dataKey` the address the data
// came from (a failed load keeps the data it had).

export const NOTHING_YET = { data: null, dataKey: null, error: null, key: null, attempt: -1 };

/**
 * Starts one load. Returns a function that drops its answer: a slow, older
 * answer must never replace a newer one. Without an address (a dialog that is
 * closed) it forgets what was settled, so opening it again starts empty.
 * @param {() => Promise<object>} get
 * @param {(update: (s: object) => object) => void} setSettled
 */
export function startLoad(get, { key, attempt }, setSettled) {
  if (!key) {
    setSettled(() => NOTHING_YET);
    return () => {};
  }
  let current = true;
  get().then(
    (data) => current && setSettled(() => ({ data, dataKey: key, error: null, key, attempt })),
    (err) => current && setSettled((s) => ({ ...s, error: err.message, key, attempt })),
  );
  return () => {
    current = false;
  };
}

/**
 * What a page may show now. `data` is this address's own data or null, never
 * another address's, so no page has to check. With keepOld (a table whose
 * filter changes) the old rows stay while the new ones load. During a reload
 * of the same address its data stays and `loading` is true.
 */
export function deriveApiState(settled, key, attempt, { keepOld = false } = {}) {
  const loading = Boolean(key) && (settled.key !== key || settled.attempt !== attempt);
  const own = Boolean(key) && settled.dataKey === key;
  return {
    data: own || (keepOld && loading) ? settled.data : null,
    error: loading || !key ? null : settled.error,
    loading,
  };
}
