// AOS26: every Figma component on one page (Figma file "Admin portal",
// Components page). Use it to check the React parts against Figma, and as a
// copy-paste reference when building the module screens.
import { useState } from 'react';
import { Alert } from '../components/ui/Alert.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { Checkbox } from '../components/ui/Checkbox.jsx';
import { Dialog } from '../components/ui/Dialog.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { Icon } from '../components/ui/Icon.jsx';
import { iconNames } from '../components/ui/icons.js';
import { Logo } from '../components/Logo.jsx';
import { ProgressBar } from '../components/ui/ProgressBar.jsx';
import { Radio } from '../components/ui/Radio.jsx';
import { SearchField } from '../components/ui/SearchField.jsx';
import { Select } from '../components/ui/Select.jsx';
import { StatCard } from '../components/ui/StatCard.jsx';
import { Table } from '../components/ui/Table.jsx';
import { Tabs } from '../components/ui/Tabs.jsx';
import { TextField } from '../components/ui/TextField.jsx';
import { Toast } from '../components/ui/Toast.jsx';
import { PageHeader } from '../components/PageHeader.jsx';

const sampleRows = [
  { id: 1, name: 'Sri Ram Abacus', plan: 'Standard', paid: '₹4,500', status: 'paid' },
  { id: 2, name: 'Bright Minds Academy', plan: 'Basic', paid: '₹1,800', status: 'unpaid' },
];

function Row({ children }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

export function ComponentsPage() {
  const [tab, setTab] = useState('overview');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toast, setToast] = useState(false);

  return (
    <>
      <PageHeader title="Components" subtitle="Every part from the Figma Components page, built in React" />

      <div className="flex flex-col gap-6">
        <Card title="Button">
          <Row>
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="tertiary">Tertiary</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="danger-quiet">Danger quiet</Button>
            <Button variant="danger-solid">Danger solid</Button>
          </Row>
          <div className="mt-3">
            <Row>
              <Button icon="plus">With icon</Button>
              <Button disabled>Disabled</Button>
              <Button busy>Save</Button>
            </Row>
          </div>
        </Card>

        <Card title="Badge">
          <Row>
            <Badge>Draft</Badge>
            <Badge tone="brand">Registration open</Badge>
            <Badge tone="warning">Exam live</Badge>
            <Badge tone="success">Results out</Badge>
            <Badge tone="danger">Expired</Badge>
            <Badge tone="accent">Pro</Badge>
            <Badge tone="success" icon="check">
              Paid
            </Badge>
            <Badge tone="warning" icon="circle">
              Unpaid
            </Badge>
          </Row>
        </Card>

        <Card title="Progress bar">
          <div className="flex flex-col gap-3">
            <ProgressBar label="Normal" used={32} limit={50} />
            <ProgressBar label="Warning" used={42} limit={50} />
            <ProgressBar label="Full" used={50} limit={50} />
            <ProgressBar label="Done" used={50} limit={50} done />
          </div>
        </Card>

        <Card title="Input, Select and Search field">
          <div className="grid gap-4 md:grid-cols-2">
            <TextField label="Academy name" placeholder="e.g. Sri Ram Abacus" />
            <TextField label="Phone" hint="10 digits, no spaces" defaultValue="98400" />
            <TextField label="Email" error="This email is already registered" defaultValue="a@b.com" />
            <TextField label="Login username" disabled defaultValue="sriram01" />
            <Select
              label="Package"
              options={[
                { value: 'basic', label: 'Basic' },
                { value: 'standard', label: 'Standard' },
                { value: 'pro', label: 'Pro' },
              ]}
            />
            <div className="flex flex-col gap-4">
              <Select
                prefix="Status"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'active', label: 'Active' },
                  { value: 'expired', label: 'Expired' },
                ]}
              />
              <SearchField placeholder="Search academies…" />
            </div>
          </div>
        </Card>

        <Card title="Checkbox, Radio and Tab">
          <div className="flex flex-col gap-4">
            <Row>
              <Checkbox label="WhatsApp same as phone" />
              <Checkbox label="Level 1" defaultChecked />
            </Row>
            <Row>
              <Radio name="release" label="Release now" defaultChecked />
              <Radio name="release" label="Release at a set time" />
            </Row>
            <Tabs
              label="Academy sections"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'overview', label: 'Overview' },
                { id: 'limits', label: 'Limits' },
                { id: 'payments', label: 'Payments' },
                { id: 'history', label: 'History' },
              ]}
            />
          </div>
        </Card>

        <div className="grid gap-6 md:grid-cols-3">
          <StatCard label="Renewals pending" value="3" helper="View academies →" to="/academies" />
          <StatCard label="Active academies" value="24" />
          <StatCard label="This month" value="₹48,500" />
        </div>

        <Card title="Table cell">
          <Table
            caption="Sample academies"
            columns={[
              { key: 'name', header: 'Academy' },
              { key: 'plan', header: 'Package' },
              { key: 'paid', header: 'Amount', align: 'right' },
              {
                key: 'status',
                header: 'Payment',
                render: (r) =>
                  r.status === 'paid' ? (
                    <Badge tone="success" icon="check">
                      Paid
                    </Badge>
                  ) : (
                    <Badge tone="warning" icon="circle">
                      Unpaid
                    </Badge>
                  ),
              },
            ]}
            rows={sampleRows}
          />
        </Card>

        <Card title="Alert">
          <div className="flex flex-col gap-3">
            <Alert title="Prices not set">Set all 3 package prices before adding academies.</Alert>
            <Alert tone="success" title="Payment received">
              ₹4,500 from Sri Ram Abacus.
            </Alert>
            <Alert tone="warning" title="Expires in 3 days">
              The academy can still renew.
            </Alert>
            <Alert tone="danger" title="Expired · read-only">
              Renew the plan to add students again.
            </Alert>
          </div>
        </Card>

        <Card title="Empty state">
          <EmptyState
            title="No academies yet"
            message="Add your first academy and its login details are sent to them."
            action={<Button icon="plus">Add academy</Button>}
          />
        </Card>

        <Card title="Dialog and Toast">
          <Row>
            <Button variant="danger" icon="trash" onClick={() => setDialogOpen(true)}>
              Delete question
            </Button>
            <Button variant="secondary" onClick={() => setToast(true)}>
              Show toast
            </Button>
          </Row>
          <Dialog
            open={dialogOpen}
            title="Delete question #212?"
            onClose={() => setDialogOpen(false)}
            actions={
              <>
                <Button variant="secondary" onClick={() => setDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="danger-solid"
                  onClick={() => {
                    setDialogOpen(false);
                    setToast(true);
                  }}
                >
                  Delete
                </Button>
              </>
            }
          >
            Past results keep their own copy of this question, so they don't change.
          </Dialog>
          {toast && (
            <Toast
              message="Question #212 deleted"
              actionLabel="Undo"
              onAction={() => setToast(false)}
              onClose={() => setToast(false)}
            />
          )}
        </Card>

        <Card title="Logo">
          <div className="flex flex-wrap gap-6">
            <div className="rounded-md bg-sidebar p-4">
              <Logo tone="light" />
            </div>
            <div className="rounded-md border border-subtle p-4">
              <Logo tone="dark" />
            </div>
          </div>
        </Card>

        <Card title={`Icons (${iconNames.length})`}>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-3">
            {iconNames.map((name) => (
              <li key={name} className="flex flex-col items-center gap-1 rounded-md bg-subtle p-3">
                <Icon name={name} className="text-icon" />
                <span className="text-xs text-secondary">{name}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
