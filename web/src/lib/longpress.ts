// Long press = HA's "more info": hold an entity ~half a second to see its history. Touch and mouse
// (pointer events). The click that follows the release is swallowed, so a long press never also toggles the light.
// Never the only way in: every entity with nothing to do on a tap opens the same sheet on a plain tap.
// `null` = off (edit mode: a tap edits there, and the handles drag).
const HOLD_MS = 550;
const SLOP_PX = 10;

/** A callback, or `{fn, ignore}`: no hold starts on a target inside `ignore` (a page-wide hold must not fire on a
 *  button or an entity that has its own tap / hold). */
export type LongpressParam = (() => void) | null | { fn: (() => void) | null; ignore: string };
const fnOf = (p: LongpressParam): (() => void) | null => (p && typeof p === 'object' ? p.fn : p);
const ignoreOf = (p: LongpressParam): string | null => (p && typeof p === 'object' ? p.ignore : null);

export function longpress(node: HTMLElement, fn: LongpressParam) {
  let cb = fnOf(fn);
  let ignore = ignoreOf(fn);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: [number, number] | null = null;
  let fired = false;

  const swallow = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const cancel = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    start = null;
  };
  const down = (e: PointerEvent): void => {
    const target = e.target as Element | null;
    if (!cb || e.button > 0 || target?.closest('[data-noswipe], [data-sort-handle], input, textarea') || (ignore && target?.closest(ignore))) return;
    // Nested holds (an entity's history inside the page-wide full-screen hold): the inner one wins.
    const inner = target?.closest('[data-hold]');
    if (inner && inner !== node) return;
    fired = false;
    start = [e.clientX, e.clientY];
    timer = setTimeout(() => {
      timer = null;
      fired = true;
      node.addEventListener('click', swallow, { capture: true, once: true });
      // The release may land on the sheet the hold just opened (not on this node): catch it on the window too,
      // else the swallower stays and eats the next real tap on this item.
      window.addEventListener('pointerup', up, { capture: true, once: true });
      window.addEventListener('pointercancel', up, { capture: true, once: true });
      navigator.vibrate?.(15);
      cb?.();
    }, HOLD_MS);
  };
  const move = (e: PointerEvent): void => {
    if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > SLOP_PX) cancel();
  };
  const up = (): void => {
    cancel();
    // The click (if any) comes right after the release; drop the swallower afterwards so a later tap still works.
    if (fired) setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 60);
  };
  // Chromium opens a context menu (or selects text) on a held touch: not on the wall.
  const menu = (e: Event): void => {
    if (cb) e.preventDefault();
  };
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', up);
  node.addEventListener('pointerleave', cancel);
  node.addEventListener('contextmenu', menu);
  node.style.setProperty('-webkit-touch-callout', 'none');
  const mark = (): void => void (cb ? node.setAttribute('data-hold', '') : node.removeAttribute('data-hold'));
  mark();
  return {
    update(next: LongpressParam): void {
      cb = fnOf(next);
      ignore = ignoreOf(next);
      mark();
      if (!cb) cancel();
    },
    destroy(): void {
      cancel();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', up);
      node.removeEventListener('pointerleave', cancel);
      node.removeEventListener('contextmenu', menu);
      node.removeEventListener('click', swallow, { capture: true });
      window.removeEventListener('pointerup', up, { capture: true });
      window.removeEventListener('pointercancel', up, { capture: true });
    },
  };
}
