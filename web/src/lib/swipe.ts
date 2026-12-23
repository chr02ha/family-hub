// Horizontal swipes change tabs; vertical swipes at the page boundary move between mobile sections.
// Native scrolling stays in charge until the page reaches its top or bottom. Nested scroll areas keep their own gesture.
import type { Action } from 'svelte/action';

export interface SwipeOptions {
  enabled: boolean;
  /** -1 = previous page (finger moved right), 1 = next page (finger moved left). */
  onswipe: (dir: -1 | 1) => void;
  /** -1 = previous section at the top, 1 = next section at the bottom. */
  onvertical?: (dir: -1 | 1) => boolean | void;
}

const OWN_GESTURE = 'input, textarea, select, [role="slider"], [role="dialog"], [data-sort-handle], [data-noswipe], .gh, nav.pages';

type ScrollEdges = { top: boolean; bottom: boolean };
type Start = { x: number; y: number; t: number; target: Element; edges: ScrollEdges | null };

function scrollsSideways(el: Element | null, root: Element): boolean {
  for (let e = el; e && e !== root; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1) {
      const ox = getComputedStyle(e).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

function hasNestedVerticalScroller(el: Element | null, root: Element): boolean {
  for (let e = el; e && e !== root; e = e.parentElement) {
    if (e === document.body || e === document.documentElement) continue;
    if (e.scrollHeight > e.clientHeight + 1) {
      const oy = getComputedStyle(e).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
    }
  }
  return false;
}

function pageEdges(): ScrollEdges {
  const root = document.scrollingElement ?? document.documentElement;
  const top = Math.max(root.scrollTop, document.body.scrollTop, window.scrollY);
  const height = Math.max(root.scrollHeight, document.body.scrollHeight);
  const max = Math.max(0, height - window.innerHeight);
  return { top: top <= 1, bottom: max <= 1 || top >= max - 1 };
}

export const swipe: Action<HTMLElement, SwipeOptions> = (node, initial) => {
  let opts = initial;
  let start: Start | null = null;
  let wheelLockedUntil = 0;

  const begin = (target: EventTarget | null, x: number, y: number): void => {
    start = null;
    const el = target instanceof Element ? target : null;
    if (!opts.enabled || !el || el.closest(OWN_GESTURE) || scrollsSideways(el, node)) return;
    start = {
      x,
      y,
      t: Date.now(),
      target: el,
      edges: opts.onvertical && !hasNestedVerticalScroller(el, node) ? pageEdges() : null,
    };
  };
  const end = (x: number, y: number): void => {
    const s = start;
    start = null;
    if (!s || !opts.enabled) return;
    const dx = x - s.x;
    const dy = y - s.y;
    const min = parseFloat(getComputedStyle(document.documentElement).fontSize) * 5;
    // A text selection made with the mouse is not a swipe.
    if (String(window.getSelection() ?? '').trim()) return;
    if (Date.now() - s.t <= 700 && Math.abs(dx) >= min && Math.abs(dx) >= Math.abs(dy) * 1.8) {
      opts.onswipe(dx < 0 ? 1 : -1);
      return;
    }
    const edges = s.edges;
    if (!edges || Math.abs(dy) < min || Math.abs(dy) < Math.abs(dx) * 1.4) return;
    // At the bottom, an upward finger motion asks for the next page; at the top, downward asks for the previous one.
    if ((dy < 0 && edges.bottom) || (dy > 0 && edges.top)) opts.onvertical?.(dy < 0 ? 1 : -1);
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
  const wheel = (e: WheelEvent): void => {
    if (!opts.enabled || !opts.onvertical || !e.deltaY) return;
    if (Date.now() < wheelLockedUntil) {
      e.preventDefault();
      return;
    }
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el.closest(OWN_GESTURE) || scrollsSideways(el, node) || hasNestedVerticalScroller(el, node)) return;
    const edges = pageEdges();
    const dir: -1 | 1 = e.deltaY > 0 ? 1 : -1;
    if ((dir === 1 && edges.bottom) || (dir === -1 && edges.top)) {
      const handled = opts.onvertical(dir);
      if (handled !== false) {
        e.preventDefault();
        wheelLockedUntil = Date.now() + 450;
      }
    }
  };
  const cancel = (): void => void (start = null);

  node.addEventListener('touchstart', touchstart, { passive: true });
  node.addEventListener('touchend', touchend, { passive: true });
  node.addEventListener('touchcancel', cancel, { passive: true });
  node.addEventListener('pointerdown', pointerdown);
  node.addEventListener('wheel', wheel, { passive: false });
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
      node.removeEventListener('wheel', wheel);
      window.removeEventListener('pointerup', pointerup);
    },
  };
};
