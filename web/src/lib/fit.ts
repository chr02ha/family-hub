// Shrink to fit. A block's content keeps its normal size while it fits; when the block is made smaller, the content
// is zoomed out (CSS `zoom`: the content gets more CSS pixels and is drawn smaller, so tiles re-flow into more columns)
// just enough to fit, down to FIT_FLOOR; below that it scrolls. Phones (no grid, page scroll) never zoom.
// Only for blocks with a fixed amount of content (device widgets, energy, car, countdowns, next up); lists scroll.

/** Smallest zoom: the smallest target (--tap, 3.6rem = 57.6 px at 1920 wide) stays >= 44 px. */
export const FIT_FLOOR = 0.77;

const fits = (el: HTMLElement): boolean => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;

/** The zoom at which `el`'s content fits (binary search; each step is one layout). */
export function fitZoom(el: HTMLElement, floor = FIT_FLOOR): number {
  el.style.zoom = '1';
  if (fits(el)) return 1;
  let lo = floor, hi = 1;
  el.style.zoom = String(lo);
  if (!fits(el)) return lo;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    el.style.zoom = String(mid);
    if (fits(el)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo * 100) / 100;
}

/** Svelte action: keeps `el` zoomed to fit while it and its content change size. `false` = always 1; a number = on, with
 *  that floor (blocks whose smallest target is bigger than --tap, e.g. the tool buttons). */
export function fit(el: HTMLElement, enabled: boolean | number) {
  let on = enabled;
  let frame = 0;
  const phone = window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px)');
  const run = (): void => {
    frame = 0;
    const z = on !== false && !phone.matches ? fitZoom(el, typeof on === 'number' ? on : FIT_FLOOR) : 1;
    el.style.zoom = z === 1 ? '' : String(z);
    el.dataset.zoom = String(z);
  };
  const later = (): void => {
    if (!frame) frame = requestAnimationFrame(run);
  };
  const ro = new ResizeObserver(later);
  ro.observe(el);
  // The content changing size (items added, values longer) also re-fits; our own zoom change settles on the same value.
  const mo = new MutationObserver(later);
  mo.observe(el, { childList: true, subtree: true, characterData: true });
  phone.addEventListener('change', later);
  later();
  return {
    update(next: boolean | number) {
      on = next;
      later();
    },
    destroy() {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      phone.removeEventListener('change', later);
      el.style.zoom = '';
    },
  };
}
