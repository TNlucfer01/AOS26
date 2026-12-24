// AOS26: every academy's name, for the "Academy" pick lists.
import { useApi } from './useApi.js';

/**
 * @returns {{ academies: object[], options: { value: string, label: string }[] }}
 *   academies also say what may be done with each now (actions); options is
 *   for a filter, with "All academies" first
 */
export function useAcademyNames() {
  const academies = useApi('/api/owner/academies/names').data?.academies ?? [];
  return {
    academies,
    options: [
      { value: '', label: 'All academies' },
      ...academies.map((a) => ({ value: String(a.id), label: a.name })),
    ],
  };
}
