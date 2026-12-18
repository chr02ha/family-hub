// Free placement of post-its inside their block. The block is a grid of small square steps;
// every note covers w x h steps and never overlaps another one. Pure functions, no DOM.

export interface Box {
  id: string;
  w: number;
  h: number;
  /** Wanted top-left step (stored, or where it is being dragged); null = automatic. */
  x: number | null;
  y: number | null;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Places the boxes in order: the first ones win their wanted spot. A box whose spot is taken goes above the note it
 * hits when there is room, else down its own column; one without a spot takes the first free spot (left to right, top to
 * bottom), so holes are filled. Then everything rises (`compactUp`): only the small gap between steps stays between notes.
 */
export function placeNotes(boxes: Box[], cols: number): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const rows: boolean[][] = [];
  const taken = (x: number, y: number): boolean => !!rows[y]?.[x];
  const free = (x: number, y: number, w: number, h: number): boolean => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (taken(i, j)) return false;
    return true;
  };
  const mark = (r: Rect): void => {
    for (let j = r.y; j < r.y + r.h; j++) {
      const row = (rows[j] ??= []);
      for (let i = r.x; i < r.x + r.w; i++) row[i] = true;
    }
  };
  for (const b of boxes) {
    const w = Math.max(1, Math.min(cols, b.w));
    const h = Math.max(1, b.h);
    const maxX = cols - w;
    const bottom = rows.length; // below everything is always free
    let best: Rect | null = null;
    if (b.x !== null && b.y !== null) {
      const wx = Math.max(0, Math.min(maxX, b.x));
      const wy = Math.max(0, b.y);
      if (free(wx, wy, w, h)) best = { x: wx, y: wy, w, h };
      else {
        // Like dashboard grids: a note in the way first tries to go above the note it hits (so dragging one note over
        // another swaps them), else it goes down in its own column to the first free spot.
        const hit = [...out.values()].filter((r) => r.x < wx + w && wx < r.x + r.w && r.y < wy + h && wy < r.y + r.h).sort((a, c) => a.y - c.y)[0]!;
        const up = hit.y - h;
        if (up >= 0 && free(wx, up, w, h)) best = { x: wx, y: up, w, h };
        else for (let y = wy; !best; y++) if (free(wx, y, w, h)) best = { x: wx, y, w, h };
      }
    } else {
      for (let y = 0; y <= bottom && !best; y++) for (let x = 0; x <= maxX && !best; x++) if (free(x, y, w, h)) best = { x, y, w, h };
    }
    best ??= { x: 0, y: bottom, w, h };
    mark(best);
    out.set(b.id, best);
  }
  return compactUp(out);
}

/**
 * Gravity up: every note rises until it touches the one above it (or the top), top to bottom. Holes left by a deleted
 * note or by sizes that do not add up close, so only the small step gap stays between notes; left / right stays free.
 */
function compactUp(places: Map<string, Rect>): Map<string, Rect> {
  const rows: boolean[][] = [];
  const free = (x: number, y: number, w: number, h: number): boolean => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (rows[j]?.[i]) return false;
    return true;
  };
  const out = new Map<string, Rect>();
  const sorted = [...places.entries()].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x);
  for (const [id, r] of sorted) {
    let y = r.y;
    while (y > 0 && free(r.x, y - 1, r.w, r.h)) y--;
    const c = { ...r, y };
    for (let j = c.y; j < c.y + c.h; j++) {
      const row = (rows[j] ??= []);
      for (let i = c.x; i < c.x + c.w; i++) row[i] = true;
    }
    out.set(id, c);
  }
  // Keep the caller's order (the map is read by id).
  return new Map([...places.keys()].map((id) => [id, out.get(id)!]));
}

/** Reading order of placed notes (top to bottom, then left to right): the order kept in HA and used by phones. */
export function readingOrder(places: Map<string, Rect>): string[] {
  return [...places.entries()].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x).map(([id]) => id);
}
