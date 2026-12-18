// Full screen: the page alone on the whole screen, no clock / weather / thought / tools column
// and no tabs; swipe still changes the page, dots at the bottom show (and pick) the page, a corner button or another
// long press goes back. Active alerts stay visible. A choice of this screen only (localStorage), like the timer.
const KEY = 'fh.fullscreen';
const stored = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};
/** `k`: how much wider a grid cell is in full screen than normally (1 outside it). Content measured in fixed steps
 *  (post-its) grows by it, so it fills its block the same way as on the normal screen. */
export const full = $state({ on: stored(), k: 1 });
export function setFull(on: boolean): void {
  full.on = on;
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: for this visit only */
  }
}
/** Where a page-wide long press must not start: anything with its own tap or hold. */
export const HOLD_IGNORE = 'button, a, input, textarea, select, [role="button"], [role="switch"], [role="slider"], [role="img"], [role="dialog"], [tabindex], .gh, nav';
