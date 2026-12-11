// AOS26: the Markitech logo (Figma: Logo/Emblem 5:14 and Logo/Wordmark 5:22).
// Figma still has a placeholder "M" circle for the emblem; we use the real
// round logo from Assests/Roundlogo.png (copied to web/public/logo.png).
// The wordmark has a Light version (on the navy sidebar) and a Dark version
// (on white pages, for example the login screen in M01).
export function LogoEmblem({ size = 32 }) {
  return <img src="/logo.png" alt="" width={size} height={size} className="shrink-0 rounded-full" />;
}

export function LogoWordmark({ tone = 'light' }) {
  const light = tone === 'light';
  return (
    <span className="flex flex-col">
      <span
        className={`font-brand text-lg leading-6 font-bold tracking-brand ${light ? 'text-on-sidebar-active' : 'text-primary'}`}
      >
        Abacus Online
      </span>
      <span
        className={`text-[10px] leading-3.5 font-medium tracking-[0.24em] uppercase ${light ? 'text-sidebar-accent' : 'text-accent'}`}
      >
        by Markitech
      </span>
    </span>
  );
}

export function Logo({ tone = 'light' }) {
  return (
    <span className="flex items-center gap-3">
      <LogoEmblem />
      <LogoWordmark tone={tone} />
    </span>
  );
}
