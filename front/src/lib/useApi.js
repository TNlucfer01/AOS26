// AOS26: the one way a page or dialog loads data. It loads an API address, and
// again when the address changes, reload() is called ("Try again") or a save on
// the page says so (pageChanged).
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api/client.js';
import { deriveApiState, NOTHING_YET, startLoad } from './apiState.js';
import { onPageChanged, pageChanges } from './pageChange.js';

/**
 * @param {string | null} path null while there is nothing to load yet
 * @param {object} [options]
 * @param {boolean} [options.keepOld] show the old data while another address
 *   loads; for a table whose filter, sort or page changes
 * @param {object} [options.body] for the few addresses that are read with POST
 * @returns {{ data: object | null, error: string | null, loading: boolean,
 *   loadedAt: number | null, reload: () => void }}
 *   data is never another address's, unless keepOld asks for it; loadedAt is when it came
 */
export function useApi(path, { keepOld = false, body } = {}) {
  const [settled, setSettled] = useState(NOTHING_YET);
  const [reloads, setReloads] = useState(0);
  const changes = useSyncExternalStore(onPageChanged, pageChanges);
  const attempt = `${reloads} ${changes}`;
  const sent = body ? JSON.stringify(body) : null;
  const key = path && (sent ? `${path} ${sent}` : path);

  useEffect(() => {
    const get = () => api(path, sent ? { method: 'POST', body: JSON.parse(sent) } : undefined);
    return startLoad(get, { key, attempt }, setSettled);
  }, [path, sent, key, attempt]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);
  return { ...deriveApiState(settled, key, attempt, { keepOld }), loadedAt: settled.at, reload };
}

/**
 * For a form that starts from loaded data: calls fill(data) once when the data
 * is there, before the form is drawn (React's "adjust state when a prop
 * changes"). Loaded again after a save on the page (pageChanged), it doesn't
 * overwrite what the owner typed. Without data (closed, another address) it
 * starts over.
 */
export function useFillOnce(data, fill) {
  const [filled, setFilled] = useState(false);
  if (Boolean(data) !== filled) {
    setFilled(!filled);
    if (data) fill(data);
  }
}
