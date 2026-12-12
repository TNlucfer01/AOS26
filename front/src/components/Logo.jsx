// AOS26: the Markitech logo (Figma: Logo/Emblem 5:14 and Logo/Wordmark 5:22).
// The emblem is the real round logo (Assests/Roundlogo.png, copied to
// front/public/logo.png) in a 2px gold ring, 40px, as in Figma.
// The wordmark is live text: MARKI + TECH in Cinzel Bold. Light version on
// the navy sidebar (MARKI white), Dark on white pages (MARKI navy).
export function LogoEmblem({ size = 40, ring = true }) {
  return (
    <img
      src="/logo.png"
      alt=""
      width={size}
      height={size}
      className={`shrink-0 rounded-full object-cover ${ring ? 'border-2 border-accent' : ''}`}
    />
  );
}

export function LogoWordmark({ tone = 'light' }) {
  const light = tone === 'light';
  return (
    <span className="font-brand text-xl leading-6 font-bold tracking-[0.02em]">
      <span className={light ? 'text-on-sidebar-active' : 'text-(--color-bg-sidebar)'}>MARKI</span>
      <span className={light ? 'text-sidebar-accent' : 'text-accent'}>TECH</span>
    </span>
  );
}

export function Logo({ tone = 'light' }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoEmblem />
      <LogoWordmark tone={tone} />
    </span>
  );
}
