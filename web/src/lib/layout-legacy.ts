// Device widgets: the older Home blocks became widgets with fixed ids (server migration 12):
// home.devices -> group:1, home.scenes -> group:2, home.climates -> group:3, home.stats -> group:4. A saved layout
// is mapped once when it arrives, so blocks keep their place; the next save stores the new ids.
import type { Layout } from './layout.svelte';

const MAP: Record<string, string> = { 'home.devices': 'group:1', 'home.scenes': 'group:2', 'home.climates': 'group:3', 'home.stats': 'group:4' };
const ren = (id: string): string => MAP[id] ?? id;

export function normalizeLayout(l: Layout | null): Layout | null {
  if (!l) return l;
  const rects = (m: Partial<Record<string, Record<string, [number, number, number, number]>>>) =>
    Object.fromEntries(Object.entries(m).map(([p, r]) => [p, Object.fromEntries(Object.entries(r ?? {}).map(([id, v]) => [ren(id), v]))]));
  const lists = (m: Partial<Record<string, string[]>> | undefined) =>
    m && Object.fromEntries(Object.entries(m).map(([p, ids]) => [p, [...new Set((ids ?? []).map(ren))]]));
  const out: Layout = { global: l.global, pages: rects(l.pages) };
  if (l.off) out.off = lists(l.off);
  if (l.add) out.add = lists(l.add);
  return out;
}
