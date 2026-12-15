// AOS26: one way to send a form to the API.
//
// Every owner form does the same dance: turn the button busy, clear the old
// message, call the API, then show the server's error either under the box it
// names (err.field) or at the top of the form. This hook does that once.
//
// Why a hook: before this, 19 forms each copied the same try/catch, and a few
// copies drifted (one forgot to clear the top message). One copy can't drift.
import { useState } from 'react';

/**
 * @param {object} [options]
 * @param {(field: string) => string | null} [options.mapField]
 *   Renames the server's field before showing the error, e.g. 'whatsapp' to
 *   'phone' when "same as phone" is ticked. Return null to show it on top.
 * @returns {{
 *   errors: Record<string, string>, setErrors: Function,
 *   problem: string | null, setProblem: Function,
 *   saving: boolean, setSaving: Function,
 *   submit: (send: () => Promise<any>) => Promise<{ ok: boolean, value?: any, error?: Error }>,
 * }}
 */
export function useFormSubmit({ mapField } = {}) {
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  // On success the button stays busy, because most forms close or move on.
  // A form that stays open calls setSaving(false) itself.
  async function submit(send) {
    setSaving(true);
    setProblem(null);
    setErrors({});
    try {
      return { ok: true, value: await send() };
    } catch (err) {
      const field = err.field ? (mapField ? mapField(err.field) : err.field) : null;
      if (field) setErrors({ [field]: err.message });
      else setProblem(err.message);
      setSaving(false);
      return { ok: false, error: err };
    }
  }

  return { errors, setErrors, problem, setProblem, saving, setSaving, submit };
}
