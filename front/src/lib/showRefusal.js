// AOS26: finds what a form refused and shows it, without React, so it can be tested.

/**
 * The first box with a mistake gets the cursor. With no such box, the first
 * message (the refusal on top, or one that belongs to no single box) is
 * scrolled into view; a screen reader already reads that one by itself.
 * @param {Pick<HTMLFormElement, 'querySelector'>} form
 */
export function showRefusal(form) {
  const box = form.querySelector('[aria-invalid="true"]');
  const shown = box ?? form.querySelector('[data-refusal]');
  shown?.scrollIntoView({ block: 'center' });
  box?.focus({ preventScroll: true });
}
