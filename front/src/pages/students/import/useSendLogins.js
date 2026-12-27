// AOS26: sends the logins of the students just imported, while the page stays
// open. The steps are in approveAll.js.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../api/client.js';
import { approveAll } from './approveAll.js';

const IDLE = { academyId: null, students: [], done: [], running: false, stopped: null };

/**
 * @returns {{ students, done, running, stopped, start: (academyId: number, students: object[]) => void,
 *   resume: () => void }} done and stopped are the ones of approveAll
 */
export function useSendLogins() {
  const [state, setState] = useState(IDLE);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  // Closing the tab half way asks first; the rest would stay Waiting approval.
  useEffect(() => {
    if (!state.running) return undefined;
    const ask = (e) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [state.running]);

  async function send(academyId, students, before) {
    setState({ academyId, students, done: before, running: true, stopped: null });
    const { done, stopped } = await approveAll(students, {
      approve: async (studentIds) => {
        const body = { academyId, studentIds };
        return (await api('/api/owner/students/approve', { method: 'POST', body })).results;
      },
      done: before,
      onProgress: (now) => setState((s) => ({ ...s, done: now })),
      isClosed: () => closed.current,
    });
    setState({ academyId, students, done, running: false, stopped });
  }

  return {
    ...state,
    start: (academyId, students) => send(academyId, students, []),
    resume: () => send(state.academyId, state.students, state.done),
  };
}
