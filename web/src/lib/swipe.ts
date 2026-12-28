// Horizontal swipes change tabs; an optional pull-to-refresh callback handles downward pulls at the top edge.
// Native scrolling stays in charge vertically, and nested scroll areas keep their own gesture.
import type { Action } from 'svelte/action';

export interface SwipeOptions {
  enabled: boolean;
  /** -1 = previous page (finger moved right), 1 = next page (finger moved left). */
  onswipe: (dir: -1 | 1) => void;
  /** Optional pull-to-refresh handler when pulling down from the top of the page. */
  onpullrefresh?: () => void;
}

const OWN_GESTURE = 'input, textarea, select, [role="slider"], [role="dialog"], [data-sort-handle], [data-noswipe], .gh, nav.pages';
const EDGE_EPS = 6;
const OVERFLOW_EPS = 6;
const EDGE_BACK_PX = 24;
const SWIPE_MAX_MS = 1000;
const HORIZ_RATIO = 1.35;
const VERT_RATIO = 1.35;
const SCROLL_DRIFT_MAX = 12;

type Start = {
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  t: number;
  scrollTop: number;
  axis: 'x' | 'y' | null;
  target: Element;
  atTop: boolean;
};

/** Something inside the swiped area that keeps the gesture for itself. A dialog *around* the area does not count:
 *  the camera and floor-plan views are dialogs with their own swipe. */
function ownGesture(el: Element, root: Element): boolean {
  const own = el.closest(OWN_GESTURE);
  return !!own && root.contains(own);
}

function scrollsSideways(el: Element | null, root: Element): boolean {
  for (let e = el; e && e !== root; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + OVERFLOW_EPS) {
      const ox = getComputedStyle(e).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

function hasNestedVerticalScroller(el: Element | null, root: Element): boolean {
  for (let e = el; e && e !== root; e = e.parentElement) {
    if (e === document.body || e === document.documentElement) continue;
    if (e.scrollHeight > e.clientHeight + OVERFLOW_EPS) {
      const oy = getComputedStyle(e).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
    }
  }
  return false;
}

function scrollTopNow(): number {
  const root = document.scrollingElement ?? document.documentElement;
  return Math.max(root.scrollTop, document.body.scrollTop, window.scrollY);
}

export const swipe: Action<HTMLElement, SwipeOptions> = (node, initial) => {
  let opts = initial;
  let start: Start | null = null;

  const begin = (target: EventTarget | null, x: number, y: number): void => {
    start = null;
    const el = target instanceof Element ? target : null;
    if (!opts.enabled || !el || ownGesture(el, node) || scrollsSideways(el, node)) return;
    start = {
      x,
      y,
      lastX: x,
      lastY: y,
      t: Date.now(),
      scrollTop: scrollTopNow(),
      axis: null,
      target: el,
      atTop: !!opts.onpullrefresh && !hasNestedVerticalScroller(el, node) && scrollTopNow() <= EDGE_EPS,
    };
  };
  const end = (x: number, y: number, fromCancel = false): void => {
    const s = start;
    start = null;
    if (!s || !opts.enabled) return;
    const dx = x - s.x;
    const dy = y - s.y;
    const min = Math.min(parseFloat(getComputedStyle(document.documentElement).fontSize) * 4, 56);
    const scrollDelta = Math.abs(scrollTopNow() - s.scrollTop);
    // A text selection made with the mouse is not a swipe.
    if (String(window.getSelection() ?? '').trim()) return;
    if (Date.now() - s.t <= SWIPE_MAX_MS && Math.abs(dx) >= min && Math.abs(dx) >= Math.abs(dy) * HORIZ_RATIO && scrollDelta <= SCROLL_DRIFT_MAX) {
      // Avoid stealing Android One UI / iOS edge-back gestures when recovering from touchcancel.
      if (fromCancel && (s.x < EDGE_BACK_PX || s.x > window.innerWidth - EDGE_BACK_PX)) return;
      opts.onswipe(dx < 0 ? 1 : -1);
      return;
    }
    if (fromCancel || !s.atTop || scrollDelta > EDGE_EPS) return;
    if (dy >= min && dy >= Math.abs(dx) * VERT_RATIO) opts.onpullrefresh?.();
  };

  const touchstart = (e: TouchEvent): void => {
    if (e.touches.length !== 1) return void (start = null);
    begin(e.target, e.touches[0]!.clientX, e.touches[0]!.clientY);
  };
  const touchmove = (e: TouchEvent): void => {
    if (!start) return;
    if (e.touches.length !== 1) return void (start = null);
    const t = e.touches[0]!;
    start.lastX = t.clientX;
    start.lastY = t.clientY;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (!start.axis && Math.hypot(dx, dy) >= 12) {
      start.axis = Math.abs(dx) >= Math.abs(dy) * 1.25 ? 'x' : 'y';
    }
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
  const cancel = (): void => {
    if (start && start.axis === 'x' && (start.lastX !== start.x || start.lastY !== start.y)) {
      end(start.lastX, start.lastY, true);
    } else {
      start = null;
    }
  };

  node.addEventListener('touchstart', touchstart, { passive: true });
  node.addEventListener('touchmove', touchmove, { passive: true });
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
      node.removeEventListener('touchmove', touchmove);
      node.removeEventListener('touchend', touchend);
      node.removeEventListener('touchcancel', cancel);
      node.removeEventListener('pointerdown', pointerdown);
      window.removeEventListener('pointerup', pointerup);
    },
  };
};
