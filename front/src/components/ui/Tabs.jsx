// AOS26: tabs (Figma: Components > Tab, node 4:64), used on Academy detail
// (Overview, Limits, Payments, History). A row of tabs with a subtle line under.
//   <Tabs label="Academy sections" tabs={[{ id: 'overview', label: 'Overview' }]}
//         value={tab} onChange={setTab} />
export function Tabs({ label, tabs, value, onChange }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap border-b border-subtle">
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm whitespace-nowrap ${
              active
                ? 'border-brand font-semibold text-brand'
                : 'border-transparent font-medium text-secondary hover:text-primary'
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
