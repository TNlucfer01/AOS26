// AOS26: waits until typing stops for `ms`, so a list isn't reloaded on every key.
import { useEffect, useState } from 'react';

export function useDebounced(value, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
