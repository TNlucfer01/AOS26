// AOS26: loads one API address and reloads it when the address changes or
// reload() is called. Returns { data, error, loading, reload }.
// Why "current": a slow, older answer must not replace a newer one.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { deriveApiState } from './apiState.js';

export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, path: null, attempt: -1 });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    api(path)
      .then((data) => current && setState({ data, error: null, path, attempt }))
      .catch((err) => current && setState((s) => ({ ...s, error: err.message, path, attempt })));
    return () => {
      current = false;
    };
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...deriveApiState(state, path, attempt), reload };
}
