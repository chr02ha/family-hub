// Device widgets fill their block. Pure: given the items (their span in cells) and the room, pick
// the number of columns whose cells fit the room best, place the items row by row (first free spot, so a big item does
// not leave a hole before a small one), then let neighbours grow over the cells left empty, so the block is covered.

export interface Piece {
  id: number;
  /** Wanted span in cells (clamped to the columns). */
  w: number;
  h: number;
}
export interface Spot {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TileGrid {
  cols: number;
  rows: number;
  spots: Spot[];
  /** True when even the smallest cells do not fit the height: rows get `minH` and the grid scrolls. */
  scroll: boolean;
}
export interface GridRoom {
  width: number;
  height: number;
  gap: number;
  /** Smallest cell (px): a one-cell tile still holds its icon + value and stays a >= 44 px target. */
  minW: number;
  minH: number;
  /** Cell shape the look is drawn for (width / height). */
  aspect: number;
}

/** Row-major first-fit placement on `cols` columns. */
export function pack(pieces: readonly Piece[], cols: number): Spot[] {
  const taken: boolean[][] = [];
  const free = (x: number, y: number, w: number, h: number): boolean => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (taken[j]?.[i]) return false;
    return true;
  };
  const spots: Spot[] = [];
  for (const p of pieces) {
    const w = Math.max(1, Math.min(cols, p.w));
    // narrower than wanted (few columns): shorter too, so a 2 x 2 camera in one column is 1 x 1, not 1 x 2
    const h = Math.max(1, Math.round((p.h * w) / Math.max(1, p.w)));
    for (let y = 0; ; y++) {
      let placed = false;
      for (let x = 0; x + w <= cols; x++) {
        if (!free(x, y, w, h)) continue;
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) (taken[j] ??= [])[i] = true;
        spots.push({ id: p.id, x, y, w, h });
        placed = true;
        break;
      }
      if (placed) break;
    }
  }
  return spots;
}

const rowsOf = (spots: readonly Spot[]): number => spots.reduce((m, s) => Math.max(m, s.y + s.h), 0);

/** Empty cells inside cols x rows become part of a neighbour: the one on the left grows right, else the one above
 *  grows down (only when the whole new column / row of cells next to it is empty). */
export function closeGaps(spots: Spot[], cols: number, rows: number): Spot[] {
  const out = spots.map((s) => ({ ...s }));
  const at = (x: number, y: number): Spot | undefined => out.find((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
  for (let guard = 0; guard < cols * rows; guard++) {
    let changed = false;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (at(x, y)) continue;
        const left = x > 0 ? at(x - 1, y) : undefined;
        if (left && left.x + left.w === x) {
          let ok = true;
          for (let j = left.y; j < left.y + left.h; j++) if (j >= rows || at(x, j)) ok = false;
          if (ok) {
            left.w++;
            changed = true;
            continue;
          }
        }
        const up = y > 0 ? at(x, y - 1) : undefined;
        if (up && up.y + up.h === y) {
          let ok = true;
          for (let i = up.x; i < up.x + up.w; i++) if (i >= cols || at(i, y)) ok = false;
          if (ok) {
            up.h++;
            changed = true;
            continue;
          }
        }
        const right = x + 1 < cols ? at(x + 1, y) : undefined;
        if (right && right.x === x + 1) {
          let ok = true;
          for (let j = right.y; j < right.y + right.h; j++) if (j >= rows || at(x, j)) ok = false;
          if (ok) {
            right.x--;
            right.w++;
            changed = true;
          }
        }
      }
    }
    if (!changed) break;
  }
  return out;
}

/** The arrangement that covers the room best: cells as close as possible to `aspect`, as few empty cells as possible,
 *  never smaller than minW x minH (then the narrowest fitting count of columns, scrolling). */
export function arrangeTiles(pieces: readonly Piece[], room: GridRoom): TileGrid {
  if (!pieces.length) return { cols: 1, rows: 0, spots: [], scroll: false };
  const { width, height, gap, minW, minH, aspect } = room;
  const maxCols = Math.max(1, Math.min(12, Math.floor((width + gap + 0.5) / (minW + gap)) /* + 0.5: float slack */));
  let best: { score: number; grid: TileGrid } | null = null;
  for (let cols = 1; cols <= maxCols; cols++) {
    const spots = pack(pieces, cols);
    const rows = rowsOf(spots);
    const cw = (width - gap * (cols - 1)) / cols;
    const ch = (height - gap * (rows - 1)) / rows;
    if (ch < minH) continue;
    const area = spots.reduce((a, s) => a + s.w * s.h, 0);
    const empty = cols * rows - area;
    // Shape error on a log scale (2x too wide = 2x too tall), plus each empty cell before it is closed.
    const score = Math.abs(Math.log(cw / ch / aspect)) + empty * 0.35;
    if (!best || score < best.score) best = { score, grid: { cols, rows, spots: closeGaps(spots, cols, rows), scroll: false } };
  }
  if (best) return best.grid;
  // Nothing fits with the wanted spans: every item one cell (a wide player becomes a normal tile) before scrolling.
  if (pieces.some((p) => p.w > 1 || p.h > 1)) {
    const small = arrangeTiles(pieces.map((p) => ({ ...p, w: 1, h: 1 })), room);
    if (!small.scroll) return small;
  }
  // Too many items for the height even with the smallest cells: as many columns as fit, rows of minH, scrolling.
  // (No gap closing here: a last row stretched over a scrolling grid looks broken.)
  const spots = pack(pieces, maxCols);
  return { cols: maxCols, rows: rowsOf(spots), spots, scroll: true };
}
