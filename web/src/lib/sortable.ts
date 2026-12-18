// Drag & drop reordering for edit mode: one Svelte action for every list and grid.
// Pointer events (touch, mouse, pen) instead of HTML5 drag & drop, which is unreliable on touch screens.
// Only a handle ([data-sort-handle]) starts a drag, so normal taps (tick a chore, toggle a light) keep
// working; items carry [data-sort-id]. The list re-renders live through `onchange`; `ondrop` saves once.
import type { Action } from 'svelte/action';

/** Numeric DB ids, or HA uids (To-do items) as strings. */
export type SortId = number | string;
export interface SortableOptions<I extends SortId = number> {
  enabled: boolean;
  ids: I[];
  onchange: (ids: I[]) => void;
  ondrop: (ids: I[]) => void;
}

export const sortable: Action<HTMLElement, SortableOptions<any>> = (node, initial) => {
  let opts = initial as SortableOptions<SortId>;
  let dragId: SortId | null = null;
  let start: SortId[] = [];
  let order: SortId[] = [];
  // data-sort-id is always a string: map it back to the caller's id (number or string).
  const idOf = (el: HTMLElement): SortId | undefined => opts.ids.find((x) => String(x) === el.dataset.sortId);
  let pointer: number | null = null;

  // Items that belong to THIS sortable (not to a nested one).
  const items = (): HTMLElement[] =>
    [...node.querySelectorAll<HTMLElement>('[data-sort-id]')].filter((el) => el.parentElement?.closest('[data-sortable]') === node);

  function down(e: PointerEvent): void {
    if (!opts.enabled || e.button > 0) return;
    const h = (e.target as HTMLElement).closest<HTMLElement>('[data-sort-handle]');
    const item = h?.closest<HTMLElement>('[data-sort-id]');
    if (!h || !item || !node.contains(h) || item.parentElement?.closest('[data-sortable]') !== node) return;
    e.preventDefault();
    dragId = idOf(item) ?? null;
    if (dragId === null) return;
    start = [...opts.ids];
    order = [...opts.ids];
    pointer = e.pointerId;
    // Listen on window, not via pointer capture: the dragged element is moved in the DOM on every
    // reorder, which can release a capture and freeze the drag after the first swap.
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    item.classList.add('sort-dragging');
    document.documentElement.classList.add('sorting');
  }

  function move(e: PointerEvent): void {
    if (dragId === null || e.pointerId !== pointer) return;
    for (const el of items()) {
      const id = idOf(el);
      if (id === undefined || id === dragId) continue;
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
      const from = order.indexOf(dragId);
      const to = order.indexOf(id);
      if (from < 0 || to < 0) return;
      order.splice(from, 1);
      order.splice(to, 0, dragId);
      opts.onchange([...order]);
      return;
    }
  }

  function up(e: PointerEvent): void {
    if (e.pointerId !== pointer) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    node.querySelector('.sort-dragging')?.classList.remove('sort-dragging');
    document.documentElement.classList.remove('sorting');
    const changed = order.some((id, i) => id !== start[i]);
    dragId = null;
    pointer = null;
    if (changed) opts.ondrop([...order]);
  }

  node.dataset.sortable = '';
  node.addEventListener('pointerdown', down);
  return {
    update(next) {
      opts = next;
    },
    destroy() {
      node.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    },
  };
};

/** Applies a local (dragged, not yet saved) order to a list; unknown/new items keep their place at the end. */
export function ordered<T extends { id: SortId }>(list: T[], order: SortId[] | null): T[] {
  if (!order) return list;
  const byId = new Map(list.map((x) => [x.id, x]));
  const out = order.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  return [...out, ...list.filter((x) => !order.includes(x.id))];
}
