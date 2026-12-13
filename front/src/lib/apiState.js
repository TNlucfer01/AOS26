// AOS26: pure state helper for useApi — computes loading and error visibility
// from the latest settled response and the active path/attempt.
export function deriveApiState(settled, path, attempt) {
  const loading = Boolean(path) && (settled.path !== path || settled.attempt !== attempt);
  return {
    data: settled.data,
    error: loading ? null : settled.error,
    loading,
  };
}
