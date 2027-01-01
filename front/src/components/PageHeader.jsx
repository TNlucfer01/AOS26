// AOS26: title row at the top of the content area (Figma: Page header, 6:153):
// title + one line on what the page is for. Page buttons go beside it, with
// the main action top-right (S-00 rule), so the eye always knows where to look.
import { usePageTitle } from '../lib/usePageTitle.js';

export function PageHeader({ title, subtitle, actions }) {
  usePageTitle(title);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-4">
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <h1 className="text-xl font-semibold text-primary">{title}</h1>
        {subtitle && <p className="text-sm text-secondary">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}
