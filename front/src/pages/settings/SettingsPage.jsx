// AOS26: Settings (Figma S-21): the automatic reminders that go to academies,
// each switched on or off. Ticking a box saves at once (no Save button), the
// same as in Figma. Login details and the owner's own messages always go out;
// these switches only stop the automatic ones.
//
// The API sends reminders by itself every hour. "Check now" runs the same
// check at once, which helps after a change or when testing.
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Checkbox } from '../../components/ui/Checkbox.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';

// The words for each reminder, in the order of the Figma table.
const REMINDERS = {
  usage_80: { name: 'Usage at 80%', when: 'Students or credits reach 80% of the limit' },
  usage_100: { name: 'Usage at 100%', when: 'Students or credits reach the limit' },
  days_7: { name: 'Plan ends in 7 days', when: '7 days before the end date' },
  days_3: { name: 'Plan ends in 3 days', when: '3 days before the end date' },
  days_1: { name: 'Plan ends in 1 day', when: '1 day before the end date' },
  expired: { name: 'Plan expired', when: 'On the day the plan ends' },
};

const CHANNEL_NAMES = { email: 'Email', whatsapp: 'WhatsApp' };

function sentBy(channels) {
  return channels.map((c) => CHANNEL_NAMES[c] ?? c).join(' and ');
}

/** "3 sent, 1 not sent." from the check's summary. */
function checkSummary(s) {
  const parts = [`${s.sent} sent`];
  if (s.failed) parts.push(`${s.failed} not sent`);
  if (s.retried) parts.push(`${s.retried} tried again`);
  const nothing = s.sent === 0 && s.failed === 0 && s.retried === 0;
  return nothing ? 'Checked. No reminders were due.' : `Checked. ${parts.join(', ')}.`;
}

export function SettingsPage() {
  const { data, error, reload } = useApi('/api/owner/settings/reminders');
  const [saving, setSaving] = useState(null);
  const [checking, setChecking] = useState(false);
  const [toast, setToast] = useState(null);
  // What the boxes show right after a tick, before the reload comes back.
  const [ticked, setTicked] = useState({});

  async function toggle(trigger, enabled) {
    setSaving(trigger);
    setTicked((t) => ({ ...t, [trigger]: enabled }));
    try {
      await api(`/api/owner/settings/reminders/${trigger}`, { method: 'PUT', body: { enabled } });
      setToast(`${REMINDERS[trigger]?.name ?? 'Reminder'} switched ${enabled ? 'on' : 'off'}.`);
      reload();
    } catch (err) {
      // Put the box back the way it was, and say why.
      setTicked((t) => ({ ...t, [trigger]: !enabled }));
      setToast(err.message);
    }
    setSaving(null);
  }

  async function checkNow() {
    setChecking(true);
    try {
      const { summary } = await api('/api/owner/settings/reminders/run', { method: 'POST', body: {} });
      setToast(checkSummary(summary));
    } catch (err) {
      setToast(err.message);
    }
    setChecking(false);
  }

  const header = (
    <PageHeader
      title="Settings"
      subtitle="Automatic messages that go to academies by email and WhatsApp."
      actions={
        data && (
          <Button variant="secondary" icon="refresh" busy={checking} busyLabel="Checking…" onClick={checkNow}>
            Check now
          </Button>
        )
      }
    />
  );

  if (error) {
    return (
      <>
        {header}
        <LoadFailed what="settings" error={error} onRetry={reload} />
      </>
    );
  }
  if (!data) {
    return (
      <>
        {header}
        <Loading what="settings" />
      </>
    );
  }

  const notReady = ['email', 'whatsapp'].filter((c) => !data.channelsReady[c]);
  const columns = [
    { key: 'name', header: 'Reminder', render: (r) => REMINDERS[r.trigger]?.name ?? r.trigger },
    { key: 'when', header: 'Sent when', render: (r) => REMINDERS[r.trigger]?.when ?? '' },
    { key: 'by', header: 'Sent by', render: (r) => sentBy(r.channels) },
    {
      key: 'on',
      header: 'Switched on',
      render: (r) => {
        const on = ticked[r.trigger] ?? r.enabled;
        return (
          <Checkbox
            label={on ? 'On' : 'Off'}
            checked={on}
            disabled={saving === r.trigger}
            aria-label={`${REMINDERS[r.trigger]?.name ?? r.trigger}: switched on`}
            onChange={(e) => toggle(r.trigger, e.target.checked)}
          />
        );
      },
    },
  ];

  return (
    <>
      {header}
      <div className="flex flex-col gap-5">
        {notReady.length > 0 && (
          <Alert
            tone="warning"
            title={`${notReady.map((c) => CHANNEL_NAMES[c]).join(' and ')} not set up yet`}
          >
            Reminders by {notReady.map((c) => CHANNEL_NAMES[c]).join(' or ')} wait until the service is set up
            on the server. Nothing is lost: each one goes out on the next check after that.
          </Alert>
        )}
        {!data.autoCheck && (
          <Alert tone="info">
            The hourly check is switched off on the server, so reminders go only when you press Check now.
          </Alert>
        )}
        {/* Figma S-21: a section title, the table, then a caption (no card around it). */}
        <h2 className="text-xl leading-7 font-semibold text-primary">Automatic reminders</h2>
        <Table columns={columns} rows={data.reminders} rowKey="trigger" caption="Automatic reminders" />
        <p className="text-xs text-muted">
          Ticking or unticking saves at once. Login details and messages you write yourself always go out.
        </p>
      </div>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
