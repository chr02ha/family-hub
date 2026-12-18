// Swipe left / right between pages.
// Touch uses touch events (a vertical scroll inside a block may cancel pointer events, never touchend); mouse and pen use
// pointer events. A swipe = mostly horizontal, at least ~5rem, within 700 ms. It is ignored when it starts on something
// that has its own horizontal gesture: drag handles, sliders, text fields, [data-noswipe] (sparkline, post-it resize,
// plan items in edit mode) or a row that scrolls sideways (sensor strip, scenes on phones, narrow member columns).
import type { Action } from 'svelte/action';

export interface SwipeOptions {
  enabled: boolean;
  /** -1 = previous page (finger moved right), 1 = next page (finger moved left). */
  onswipe: (dir: -1 | 1) => void;
}

const OWN_GESTURE = 'input, textarea, select, [role="slider"], [data-sort-handle], [data-noswipe], .gh';

function scrollsSideways(el: Element | null, root: Element): boolean {
  for (let e = el; e && e !== root; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1) {
      const ox = getComputedStyle(e).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

export const swipe: Action<HTMLElement, SwipeOptions> = (node, initial) => {
  let opts = initial;
  let start: { x: number; y: number; t: number } | null = null;

  const begin = (target: EventTarget | null, x: number, y: number): void => {
    start = null;
    const el = target instanceof Element ? target : null;
    if (!opts.enabled || !el || el.closest(OWN_GESTURE) || scrollsSideways(el, node)) return;
    start = { x, y, t: Date.now() };
  };
  const end = (x: number, y: number): void => {
    const s = start;
    start = null;
    if (!s || !opts.enabled) return;
    const dx = x - s.x;
    const dy = y - s.y;
    const min = parseFloat(getComputedStyle(document.documentElement).fontSize) * 5;
    if (Date.now() - s.t > 700 || Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    // A text selection made with the mouse is not a swipe.
    if (String(window.getSelection() ?? '').trim()) return;
    opts.onswipe(dx < 0 ? 1 : -1);
  };

  const touchstart = (e: TouchEvent): void => {
    if (e.touches.length !== 1) return void (start = null);
    begin(e.target, e.touches[0]!.clientX, e.touches[0]!.clientY);
  };
  const touchend = (e: TouchEvent): void => {
    const t = e.changedTouches[0];
    if (t) end(t.clientX, t.clientY);
  };
  const pointerdown = (e: PointerEvent): void => {
    // Touch is handled above; handlers that took the pointer (drags) called preventDefault.
    if (e.pointerType === 'touch' || e.button > 0 || e.defaultPrevented) return;
    begin(e.target, e.clientX, e.clientY);
  };
  const pointerup = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') end(e.clientX, e.clientY);
  };
  const cancel = (): void => void (start = null);

  node.addEventListener('touchstart', touchstart, { passive: true });
  node.addEventListener('touchend', touchend, { passive: true });
  node.addEventListener('touchcancel', cancel, { passive: true });
  node.addEventListener('pointerdown', pointerdown);
  window.addEventListener('pointerup', pointerup);
  return {
    update(next) {
      opts = next;
    },
    destroy() {
      node.removeEventListener('touchstart', touchstart);
      node.removeEventListener('touchend', touchend);
      node.removeEventListener('touchcancel', cancel);
      node.removeEventListener('pointerdown', pointerdown);
      window.removeEventListener('pointerup', pointerup);
    },
  };
};
