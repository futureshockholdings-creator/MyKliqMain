/**
 * Fits the whole mobile bottom bar on screen without sideways scrolling.
 * Roomy phones are untouched; narrower ones get tighter spacing, and only if
 * that is still too wide (long translations, large system text) it scales down.
 */
export function fitNavigation(bar: HTMLElement) {
  const viewport = bar.querySelector<HTMLElement>(".mobile-navigation-scroll");
  const row = bar.querySelector<HTMLElement>(".mobile-navigation-row");
  if (!viewport || !row) return;

  // Always measure from the normal layout.
  bar.classList.remove("is-compact");
  row.style.removeProperty("zoom");
  const available = viewport.clientWidth;
  if (!available || row.scrollWidth <= available) return;

  bar.classList.add("is-compact");
  // In compact mode the row stretches, so compare what its items really need.
  const needed = Array.from(row.children).reduce(
    (total, child) => total + (child as HTMLElement).offsetWidth, 0);
  if (needed > available) {
    row.style.setProperty("zoom", String(Math.floor((available / needed) * 1000) / 1000));
  }
}
