// AOS26: every academy's name, for the "Academy" pick lists.
import { useApi } from './useApi.js';

/**
 * @returns {{ academies: object[], options: { value: string, label: string }[], failed: object | null }}
 *   academies also say what may be done with each now (actions); options is
 *   for a filter, with "All academies" first. failed is what LoadFailed shows
 *   when the names couldn't be read: without them the lists are empty and
 *   nothing can be approved, so every page that asks shows it.
 */
export function useAcademyNames() {
  const { data, error, reload } = useApi('/api/owner/academies/names');
  const academies = data?.academies ?? [];
  return {
    academies,
    options: [
      { value: '', label: 'All academies' },
      ...academies.map((a) => ({ value: String(a.id), label: a.name })),
    ],
    failed: error ? { what: 'the academies', error, onRetry: reload } : null,
  };
}
