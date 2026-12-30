// AOS26: card, the white box that groups content (Figma: Components > Card, 6:158).
// White surface, subtle border, 12px corners, soft card shadow, 24px padding.
export function Card({ title, actions, className = '', children, ...rest }) {
  return (
    <section className={`rounded-lg border border-subtle bg-surface p-4 shadow-card ${className}`} {...rest}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          {title && <h2 className="flex-1 text-base font-semibold text-primary">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
