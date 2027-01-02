// AOS26: sends the logins of the students just imported, or of every waiting one
// (ApproveAll.jsx), while the page stays open. The steps are in approveAll.js.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../api/client.js';
import { approveAll } from './approveAll.js';

const IDLE = { academyId: null, students: [], done: [], running: false, stopped: null };

/** The question when the page is left while they go, for useRunningGuard. */
export const STOP_SENDING = {
  title: 'Stop sending logins?',
  text: 'Logins are still going out, a few at a time. If you leave now, the students not reached yet stay Waiting approval.',
  stay: 'Stay here',
  leave: 'Stop and leave',
};

/**
 * @returns {{ students, done, running, stopped, start: (academyId: number, students: object[]) => void,
 *   resume: () => void }} done and stopped are the ones of approveAll; academyId is null when
 *   each student has their own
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

  async function send(academyId, students, before) {
    setState({ academyId, students, done: before, running: true, stopped: null });
    const { done, stopped } = await approveAll(students, {
      approve: async (studentIds, own) => {
        const body = { academyId: own ?? academyId, studentIds };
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
