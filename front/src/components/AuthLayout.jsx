// AOS26: the frame for the screens you see before logging in (S-01, S-02 and
// the new-password page): logo on top, one white box in the middle.
import { usePageTitle } from '../lib/usePageTitle.js';
import { Logo } from './Logo.jsx';

export function AuthLayout({ title, subtitle, children }) {
  usePageTitle(title);
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-8 px-4 py-12">
      <Logo tone="dark" />
      <section className="w-full max-w-sm rounded-lg border border-subtle bg-surface p-6 shadow-card sm:p-8">
        <h1 className="text-xl font-semibold text-primary">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-secondary">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}
