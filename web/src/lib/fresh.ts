// Live updates win over older answers. On every (re)connect the page reloads everything (bootstrap, alerts…)
// while live SSE events keep coming; an answer the server computed before a live event must not undo it (e.g. an HA
// drop during a resync hiding the "No Home Assistant" note, a settings change or a closed alert coming back). Each live
// event kind counts up; a loader remembers the count when it asks and drops that part of the answer if it moved.
const seq: Record<string, number> = {};

/** A live event of this kind arrived. */
export function bump(kind: string): void {
  seq[kind] = (seq[kind] ?? 0) + 1;
}
/** Before a request: the current count. */
export function mark(kind: string): number {
  return seq[kind] ?? 0;
}
/** After the answer: a live event of this kind came in meanwhile (the answer is older). */
export function stale(kind: string, at: number): boolean {
  return (seq[kind] ?? 0) !== at;
}
