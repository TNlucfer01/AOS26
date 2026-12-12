// AOS26: loads one API address and reloads it when the address changes or
// reload() is called. Returns { data, error, reload }.
// Why "current": a slow, older answer must not replace a newer one.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';

export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, path: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    api(path)
      .then((data) => current && setState({ data, error: null, path }))
      .catch((err) => current && setState((s) => ({ ...s, error: err.message })));
    return () => {
      current = false;
    };
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data: state.data, error: state.error, loading: state.path !== path && !state.error, reload };
}
