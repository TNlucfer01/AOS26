// AOS26: radio choice (Figma: Components > Radio, node 4:59), e.g. question
// type, package choice, release Now/At. Group radios with the same `name`.
export function Radio({ label, className = '', ...inputProps }) {
  return (
    <label className={`inline-flex items-center gap-2 text-sm text-primary ${className}`}>
      <input
        type="radio"
        // Selected = blue ring, white gap, blue dot (drawn with an inner shadow).
        className="size-4.5 appearance-none rounded-full border border-input bg-surface checked:border-2 checked:border-brand checked:bg-brand checked:shadow-[inset_0_0_0_3px_var(--color-bg-surface)] disabled:opacity-45"
        {...inputProps}
      />
      {label}
    </label>
  );
}
