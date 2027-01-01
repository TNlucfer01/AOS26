// AOS26: S-14 Packages (M05). The packages academies can buy and the
// add-ons, such as a credit top-up. Since the owner audit (12 Dec) the owner
// can add a package and retire one: a retired package stays with academies
// already on it, but can't be picked for a new plan or renewal.
// Every list is a data table (owner's rule, 11 Dec), not cards.
//
// Assessment credits: a package gives credits per month; a plan of N months
// gets N times that at the start, as one pool. Each student who takes an
// assessment uses 1 credit. Unused credits end with the plan.
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.jsx';
import { GstPriceBreakdown } from '../../components/GstPriceBreakdown.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { ConfirmDialog } from '../../components/FormDialog.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { pageChanged } from '../../lib/pageChange.js';
import { useApi } from '../../lib/useApi.js';
import { formatCount } from '../../lib/money.js';
import { PackageDialog } from './components/PackageDialog.jsx';
import { AddonDialog } from './components/AddonDialog.jsx';

function academiesText(n) {
  return n === 1 ? '1 academy' : `${n} academies`;
}

function addonGives(a) {
  const parts = [];
  if (a.extraCredits) parts.push(`+${formatCount(a.extraCredits)} credits`);
  if (a.extraStudents) parts.push(`+${formatCount(a.extraStudents)} students`);
  return parts.join(', ');
}

export function PackagesPage() {
  const { data, error, reload } = useApi('/api/owner/packages'); // { packages, addons }
  const [editingPackage, setEditingPackage] = useState(null);
  const [editingAddon, setEditingAddon] = useState(null); // an add-on, or 'new'
  const [toast, setToast] = useState(null);
  // What the owner asked to delete: { kind: 'package' | 'addon', item }
  const [deleting, setDeleting] = useState(null);
  // The package the owner pressed Retire on, waiting for them to confirm.
  const [retiring, setRetiring] = useState(null);
  const [offering, setOffering] = useState(null); // the id of the one being offered again

  function packageSaved({ package: saved, academiesKeepingOldPrice }, isNew) {
    pageChanged();
    setEditingPackage(null);
    setToast(
      isNew
        ? `${saved.name} added.`
        : academiesKeepingOldPrice
          ? `${saved.name} saved. ${academiesText(academiesKeepingOldPrice)} keep the old price until renewal.`
          : `${saved.name} saved.`,
    );
  }

  async function offerAgain(p) {
    setOffering(p.id);
    try {
      const { package: saved } = await api(`/api/owner/packages/${p.id}/unretire`, {
        method: 'POST',
        body: {},
      });
      pageChanged();
      setToast(`${saved.name} is offered again.`);
    } catch (err) {
      setToast(err);
    } finally {
      setOffering(null);
    }
  }

  function addonSaved(saved, isNew) {
    pageChanged();
    setEditingAddon(null);
    setToast(isNew ? `${saved.name} added.` : `${saved.name} saved.`);
  }

  if (!data) {
    return (
      <>
        <PageHeader title="Packages" />
        {error ? (
          <LoadFailed what="the packages" error={error} onRetry={reload} />
        ) : (
          <Loading what="packages" />
        )}
      </>
    );
  }

  const notSet = data.packages.filter((p) => p.pricePerMonthPaise === null && !p.retiredAt);

  const packageColumns = [
    {
      key: 'name',
      header: 'Package',
      sortValue: (r) => r.name,
      render: (p) => (
        <span className="flex items-center gap-2">
          <span className="font-semibold">{p.name}</span>
          {p.retiredAt && <Badge tone="neutral">Retired</Badge>}
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Price per month',
      sortValue: (r) => r.pricePerMonthPaise,
      align: 'right',
      render: (p) => (
        <GstPriceBreakdown
          totalPaise={p.priceWithGstPerMonthPaise}
          basePaise={p.pricePerMonthPaise}
          gstPaise={p.gstPerMonthPaise}
        />
      ),
    },
    {
      key: 'students',
      header: 'Student limit',
      sortValue: (r) => r.studentLimit,
      align: 'right',
      render: (p) => <span className="tabular-nums">{formatCount(p.studentLimit)}</span>,
    },
    {
      key: 'credits',
      header: 'Credits per month',
      sortValue: (r) => r.creditsPerMonth,
      align: 'right',
      render: (p) => <span className="tabular-nums">{formatCount(p.creditsPerMonth)}</span>,
    },
    {
      key: 'using',
      header: 'Academies on it',
      sortValue: (r) => r.academiesUsing,
      align: 'right',
      render: (p) => <span className="tabular-nums">{p.academiesUsing}</span>,
    },
    {
      key: 'edit',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (p) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="tertiary"
            icon="edit"
            onClick={() => setEditingPackage(p)}
            aria-label={`Edit ${p.name}`}
          >
            Edit
          </Button>
          <Button
            variant="tertiary"
            busy={offering === p.id}
            aria-label={p.retiredAt ? `Offer ${p.name} again` : `Retire ${p.name}`}
            onClick={() => (p.retiredAt ? offerAgain(p) : setRetiring(p))}
          >
            {p.retiredAt ? 'Offer again' : 'Retire'}
          </Button>
          <Button
            variant="danger-quiet"
            icon="trash"
            className="ml-3"
            onClick={() => setDeleting({ kind: 'package', item: p })}
            aria-label={`Delete ${p.name}`}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  const addonColumns = [
    {
      key: 'name',
      header: 'Add-on',
      sortValue: (r) => r.name,
      render: (a) => <span className="font-semibold">{a.name}</span>,
    },
    { key: 'gives', header: 'Gives', sortValue: (r) => addonGives(r), render: addonGives },
    {
      key: 'price',
      header: 'Price',
      sortValue: (r) => r.pricePaise,
      align: 'right',
      render: (a) => (
        <GstPriceBreakdown totalPaise={a.priceWithGstPaise} basePaise={a.pricePaise} gstPaise={a.gstPaise} />
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => (r.isOffered ? 'Offered' : 'Hidden'),
      render: (a) =>
        a.isOffered ? (
          <Badge tone="success" icon="check">
            Offered
          </Badge>
        ) : (
          <Badge tone="neutral" icon="eye-off">
            Hidden
          </Badge>
        ),
    },
    {
      key: 'using',
      header: 'Academies using it',
      sortValue: (r) => r.academiesUsing,
      align: 'right',
      render: (a) => <span className="tabular-nums">{a.academiesUsing}</span>,
    },
    {
      key: 'edit',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (a) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="tertiary"
            icon="edit"
            onClick={() => setEditingAddon(a)}
            aria-label={`Edit ${a.name}`}
          >
            Edit
          </Button>
          <Button
            variant="danger-quiet"
            icon="trash"
            className="ml-3"
            onClick={() => setDeleting({ kind: 'addon', item: a })}
            aria-label={`Delete ${a.name}`}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Packages"
        subtitle="The plans academies can buy, and the add-ons they can buy on top."
        actions={
          <Button icon="plus" onClick={() => setEditingPackage('new')}>
            New package
          </Button>
        }
      />

      <div className="flex flex-col gap-8">
        {error && <LoadFailed what="the packages" error={error} onRetry={reload} />}
        {notSet.length > 0 && (
          <Alert tone="warning" title="Set every package price before adding academies.">
            Not set yet: {notSet.map((p) => p.name).join(', ')}.
          </Alert>
        )}

        <section className="flex flex-col gap-3" aria-labelledby="packages-heading">
          <h2 id="packages-heading" className="text-lg font-semibold text-primary">
            Packages
          </h2>
          <Table caption="Packages" columns={packageColumns} rows={data.packages} />
          <p className="text-sm text-secondary">
            Credits are one pool per academy: each student who takes an assessment uses 1 credit. A plan of 3
            months gets 3 times the monthly credits at the start, and unused credits end with the plan.
          </p>
        </section>

        <section className="flex flex-col gap-3" aria-labelledby="addons-heading">
          <div className="flex items-center gap-4">
            <h2 id="addons-heading" className="flex-1 text-lg font-semibold text-primary">
              Add-ons
            </h2>
            <Button variant="secondary" icon="plus" onClick={() => setEditingAddon('new')}>
              Add add-on
            </Button>
          </div>
          <Table
            caption="Add-ons"
            columns={addonColumns}
            rows={data.addons}
            empty={{
              icon: 'package',
              title: 'No add-ons yet',
              message: 'Add a top-up, such as 500 extra assessment credits, for academies that run out.',
            }}
          />
        </section>
      </div>

      {editingPackage && (
        <PackageDialog
          pkg={editingPackage === 'new' ? null : editingPackage}
          onClose={() => setEditingPackage(null)}
          onSaved={packageSaved}
        />
      )}
      {editingAddon && (
        <AddonDialog
          addon={editingAddon === 'new' ? null : editingAddon}
          onClose={() => setEditingAddon(null)}
          onSaved={addonSaved}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.item.name}?`}
          label="Delete"
          busyLabel="Deleting…"
          danger
          send={() =>
            api(`/api/owner/${deleting.kind === 'package' ? 'packages' : 'addons'}/${deleting.item.id}`, {
              method: 'DELETE',
            })
          }
          onDone={() => {
            setDeleting(null);
            setToast(`${deleting.item.name} deleted.`);
            pageChanged();
          }}
          onClose={() => setDeleting(null)}
        >
          <p>
            This can't be undone. If an academy has already bought it, it can't be deleted:
            {deleting.kind === 'package' ? ' retire it instead.' : ' hide it instead.'}
          </p>
        </ConfirmDialog>
      )}
      {retiring && (
        <ConfirmDialog
          title={`Retire ${retiring.name}?`}
          label="Retire"
          busyLabel="Retiring…"
          send={() => api(`/api/owner/packages/${retiring.id}/retire`, { method: 'POST', body: {} })}
          onDone={() => {
            setRetiring(null);
            setToast(`${retiring.name} retired. Academies on it keep it until they renew.`);
            pageChanged();
          }}
          onClose={() => setRetiring(null)}
        >
          <p>
            New academies can't pick it. Academies on it keep it until they renew. You can offer it again
            later.
          </p>
        </ConfirmDialog>
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} duration={6000} />}
    </>
  );
}
