// Notes page backed by Home Assistant To-do lists: the shopping list is HA's
// "Shopping list" and the post-its are a Local To-do list (`NOTES_LIST_NAME`, created once if it does not exist),
// so the same items show in the HA app, in voice assistants and on the wall.
// SECURITY: only the two lists chosen in the settings (or found by name) are read or written; writes use
// fixed todo.* services with validated text; the browser never names a list, a service or an HA uid that
// is not in the current list. The only HA configuration change is creating the notes Local To-do list
// (config flow `local_todo`, fixed name), at most once per process and only when no notes list exists.
// Thought of the day (`QUOTES_LIST_NAME`): a third Local To-do list, created once and filled once with server/quotes.ts;
// the wall only reads it. COMPLIANCE: item texts are typed by the family (short free text) and live in HA (.storage, HA backups);
// Family Hub keeps only which note uids are pinned (no text) in `todo_pins`, pruned when the item goes.
import type { Db } from '../db.ts';
import type { NoteLook } from '../agenda.ts';
import type { Logger } from '../logger.ts';
import type { PublicSettings } from '../settings.ts';
import type { HaClient } from './client.ts';
import { QUOTES, quoteIndex } from '../quotes.ts';

/** `quote`: the thought-of-the-day list (one thought per day, read-only from the wall). */
export type ListKind = 'shopping' | 'note' | 'quote';
export interface TodoItem {
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
  /** Due date (YYYY-MM-DD) held by HA; a due date-time is cut to its day. */
  due?: string;
}
/** What the wall gets (`id` is the HA uid). */
export interface Note {
  id: string;
  kind: ListKind;
  text: string;
  pinned: boolean;
  done: boolean;
  /** Post-its only: local display choices (see migrations 9-10). */
  look?: NoteLook;
  /** Post-its only: "until" day, stored in HA as the item's due date; null = none. */
  due?: string | null;
}

const AUTO_LOOK: NoteLook = { color: null, fold: null, w: null, h: null, x: null, y: null };

/** HA TodoListEntityFeature bits. */
export const TODO_CREATE = 1;
export const TODO_DELETE = 2;
export const TODO_UPDATE = 4;
export const TODO_MOVE = 8;
export const TODO_DUE_DATE = 16;
export const NOTES_LIST_NAME = 'Notițe';
export const QUOTES_LIST_NAME = 'Gândul zilei';
const SEEDED_KEY = 'internal:quotes_seeded';
const CREATED_KEY = 'internal:quotes_created'; // we made the list: an interrupted fill may be resumed
const UID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const MAX_ITEMS = 200;

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const NAMES: Record<ListKind, string[]> = {
  shopping: ['shopping list', 'lista de cumparaturi', 'cumparaturi'],
  note: ['notite', 'notes'],
  quote: ['gandul zilei', 'thought of the day'],
};
const DEFAULT_IDS: Record<ListKind, string> = { shopping: 'todo.shopping_list', note: 'todo.notite', quote: 'todo.gandul_zilei' };

/** Some To-do integrations turn line breaks into spaces: a new item is found again either way. */
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

export class TodoError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

function parseItems(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) return [];
  const out: TodoItem[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    const o = r as Record<string, unknown>;
    if (typeof o.uid !== 'string' || !UID_RE.test(o.uid) || typeof o.summary !== 'string') continue;
    // Only uid, text, status and the due day are kept: descriptions never reach the browser.
    const due = typeof o.due === 'string' && /^\d{4}-\d{2}-\d{2}/.test(o.due) ? o.due.slice(0, 10) : undefined;
    out.push({ uid: o.uid, summary: o.summary.slice(0, 500), status: o.status === 'completed' ? 'completed' : 'needs_action', ...(due ? { due } : {}) });
  }
  return out;
}

export interface TodoDeps {
  db: Db;
  ha: HaClient | null;
  log: Logger;
  restUrl: string;
  token: string;
  settings: () => PublicSettings;
  /** Items of a list changed (pushed by HA, from any client). */
  onChange: (what?: 'notes' | 'quote') => void;
  fetch?: typeof fetch;
}

export class TodoService {
  #d: TodoDeps;
  #items = new Map<string, TodoItem[]>();
  #subs = new Map<string, () => void>();
  #createTried = new Set<ListKind>();
  #stopped = false;

  constructor(deps: TodoDeps) {
    this.#d = deps;
    deps.ha?.on('status', (up: boolean) => {
      if (up) void this.sync();
    });
    // A list appearing/disappearing (e.g. the one we just created) changes which entity is used.
    deps.ha?.on('state', (id: string, s: unknown) => {
      if (id.startsWith('todo.') && (!s || !this.#subs.has(id))) this.#resubscribe();
    });
    if (deps.ha?.connected) void this.sync();
  }

  /** The list entity used for a kind: the setting if that list exists, else found by entity id / name. */
  entity(kind: ListKind): string | null {
    const ha = this.#d.ha;
    if (!ha) return null;
    const set = this.#d.settings();
    const chosen = kind === 'shopping' ? set.todo_shopping : kind === 'note' ? set.todo_notes : set.todo_quotes;
    if (chosen) return ha.states.has(chosen) ? chosen : null;
    if (ha.states.has(DEFAULT_IDS[kind])) return DEFAULT_IDS[kind];
    for (const s of ha.states.values()) {
      if (!s.entity_id.startsWith('todo.')) continue;
      const name = typeof s.attributes.friendly_name === 'string' ? fold(s.attributes.friendly_name) : '';
      if (NAMES[kind].includes(name)) return s.entity_id;
    }
    return null;
  }

  features(entity: string): number {
    return Number(this.#d.ha?.states.get(entity)?.attributes.supported_features ?? 0);
  }

  /** Called on connect and when settings change: make sure the notes list exists, (re)subscribe. */
  async sync(): Promise<void> {
    if (this.#stopped || !this.#d.ha?.connected) return;
    const set = this.#d.settings();
    if (!this.entity('note') && !set.todo_notes && !this.#createTried.has('note')) {
      this.#createTried.add('note');
      await this.#createList(NOTES_LIST_NAME);
      if (this.#stopped) return; // the server may have closed the DB meanwhile
    }
    // Thought of the day: created and filled once with the fixed list (server/quotes.ts) in the family language.
    if (set.quote_enabled && !set.todo_quotes && !this.#createTried.has('quote') && !this.#flag(SEEDED_KEY)) {
      if (!this.entity('quote')) {
        this.#createTried.add('quote');
        if (await this.#createList(QUOTES_LIST_NAME)) {
          if (this.#stopped) return;
          this.#setFlag(CREATED_KEY);
          await this.#seedQuotes(set.language);
        }
      } else if (this.#flag(CREATED_KEY)) {
        // Our own list, but the fill was interrupted (restart): finish it. A list the family made is never touched.
        this.#createTried.add('quote');
        await this.#seedQuotes(set.language);
      }
    }
    if (!this.#stopped) this.#resubscribe();
  }

  #flag(key: string): boolean {
    return !!this.#d.db.prepare('SELECT 1 FROM settings WHERE key = ?').get(key);
  }

  #setFlag(key: string): void {
    this.#d.db.prepare("INSERT INTO settings (key, value) VALUES (?, 'true') ON CONFLICT(key) DO NOTHING").run(key);
  }

  async #seedQuotes(language: string): Promise<void> {
    // The new entity shows up through state_changed shortly after the config flow.
    for (let i = 0; i < 50 && !this.#stopped && !this.entity('quote'); i++) await new Promise((r) => setTimeout(r, 200));
    if (this.#stopped) return;
    const e = this.entity('quote');
    if (!e) return;
    try {
      // An interrupted fill (restart, HA hiccup) resumes without duplicates: texts already there are skipped.
      const res = (await this.#d.ha!.todoCommand('todo/item/list', { entity_id: e })) as { items?: unknown };
      const have = new Set(parseItems(res?.items).map((i) => i.summary));
      const lang = language === 'ro' ? 'ro' : 'en'; // the quotes exist in these two
      for (const q of QUOTES) {
        if (this.#stopped) return;
        if (!have.has(q[lang])) await this.#d.ha!.callService('todo', 'add_item', { item: q[lang] }, e);
      }
      if (this.#stopped) return;
      // Never again, even if the family empties the list on purpose.
      this.#setFlag(SEEDED_KEY);
      this.#d.log.info('filled the thought-of-the-day list', { items: QUOTES.length });
    } catch (err) {
      this.#d.log.warn('could not fill the thought-of-the-day list', { error: (err as Error).message });
    }
  }

  /** Thought of the day: open items of the quotes list in HA order, one per day (family time zone). */
  quote(dayKey: string, skip = 0): { text: string | null; list: string | null } {
    if (!this.entity('quote')) void this.sync(); // e.g. just turned on in Admin: create + fill once
    this.#resubscribe();
    const items = (this.items('quote') ?? []).filter((i) => i.status === 'needs_action');
    const base = quoteIndex(dayKey, items.length);
    const i = base < 0 ? base : (base + skip) % items.length;
    return { text: i < 0 ? null : items[i]!.summary.slice(0, 300), list: this.items('quote') ? this.entity('quote') : null };
  }

  #resubscribe(): void {
    const ha = this.#d.ha;
    if (!ha || this.#stopped) return;
    const kinds: ListKind[] = this.#d.settings().quote_enabled ? ['shopping', 'note', 'quote'] : ['shopping', 'note'];
    const want = new Set(kinds.map((k) => this.entity(k)).filter((e): e is string => !!e));
    for (const [e, off] of this.#subs) {
      if (want.has(e)) continue;
      off();
      this.#subs.delete(e);
      this.#items.delete(e);
    }
    for (const e of want) {
      if (this.#subs.has(e)) continue;
      this.#subs.set(
        e,
        ha.subscribeTodo(e, (raw) => {
          if (this.#stopped) return;
          this.#items.set(e, parseItems(raw));
          if (e === this.entity('note')) this.#prunePins(e);
          this.#d.onChange(e === this.entity('quote') ? 'quote' : 'notes');
        }),
      );
    }
  }

  // SECURITY: one config flow, fixed handler and one of two fixed names, admin REST endpoint of HA (admin token).
  async #createList(name: typeof NOTES_LIST_NAME | typeof QUOTES_LIST_NAME): Promise<boolean> {
    const f = this.#d.fetch ?? fetch;
    const base = `${this.#d.restUrl}/api/config/config_entries/flow`;
    const headers = { authorization: `Bearer ${this.#d.token}`, 'content-type': 'application/json' };
    try {
      const r1 = await f(base, { method: 'POST', headers, body: JSON.stringify({ handler: 'local_todo', show_advanced_options: false }), signal: AbortSignal.timeout(15_000) });
      const flow = (await r1.json()) as { flow_id?: unknown; type?: unknown };
      if (!r1.ok || typeof flow.flow_id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(flow.flow_id)) throw new Error(`flow start ${r1.status}`);
      const r2 = await f(`${base}/${flow.flow_id}`, { method: 'POST', headers, body: JSON.stringify({ todo_list_name: name }), signal: AbortSignal.timeout(15_000) });
      const done = (await r2.json()) as { type?: unknown };
      if (!r2.ok || done.type !== 'create_entry') throw new Error(`flow step ${r2.status}`);
      this.#d.log.info('created a To-do list in HA', { name });
      return true;
    } catch (e) {
      this.#d.log.warn('could not create a To-do list', { name, error: (e as Error).message });
      return false;
    }
  }

  /** Current items, or null when the list is missing / HA is down. */
  items(kind: ListKind): TodoItem[] | null {
    const e = this.entity(kind);
    return e ? (this.#items.get(e) ?? null) : null;
  }

  pins(): Set<string> {
    return new Set((this.#d.db.prepare('SELECT uid FROM todo_pins').all() as Array<{ uid: string }>).map((r) => r.uid));
  }

  #prunePins(entity: string): void {
    const live = new Set((this.#items.get(entity) ?? []).map((i) => i.uid));
    for (const uid of this.pins()) if (!live.has(uid)) this.#d.db.prepare('DELETE FROM todo_pins WHERE uid = ?').run(uid);
    for (const uid of this.looks().keys()) if (!live.has(uid)) this.#d.db.prepare('DELETE FROM todo_note_looks WHERE uid = ?').run(uid);
  }

  looks(): Map<string, NoteLook> {
    const rows = this.#d.db.prepare('SELECT uid, color, fold, w, h, x, y FROM todo_note_looks').all() as Array<{ uid: string; color: number | null; fold: number | null; w: number | null; h: number | null; x: number | null; y: number | null }>;
    return new Map(rows.map((r) => [r.uid, { color: r.color, fold: r.fold === null ? null : r.fold === 1, w: r.w, h: r.h, x: r.x, y: r.y }]));
  }

  /** COMPLIANCE: display choices by uid only (no text). The all-automatic look is stored as no row. */
  setLook(uid: string, look: NoteLook, notify = true): void {
    // x / y missing = keep the stored place.
    const cur = this.looks().get(uid);
    const l = { ...look, x: look.x !== undefined ? look.x : (cur?.x ?? null), y: look.y !== undefined ? look.y : (cur?.y ?? null) };
    if (l.color === null && l.fold === null && l.w === null && l.h === null && l.x === null) this.#d.db.prepare('DELETE FROM todo_note_looks WHERE uid = ?').run(uid);
    else
      this.#d.db
        .prepare('INSERT INTO todo_note_looks (uid, color, fold, w, h, x, y) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET color = excluded.color, fold = excluded.fold, w = excluded.w, h = excluded.h, x = excluded.x, y = excluded.y')
        .run(uid, l.color, l.fold === null ? null : l.fold ? 1 : 0, l.w, l.h, l.x, l.y);
    if (notify) this.#d.onChange();
  }

  /** Free placement of several post-its at once (one drop can push others aside). Ids already checked. */
  setPlaces(places: Array<{ id: string; x: number; y: number }>): void {
    const looks = this.looks();
    this.#d.db.exec('BEGIN');
    try {
      for (const p of places) this.setLook(p.id, { ...(looks.get(p.id) ?? AUTO_LOOK), x: p.x, y: p.y }, false);
      this.#d.db.exec('COMMIT');
    } catch (e) {
      this.#d.db.exec('ROLLBACK');
      throw e;
    }
    this.#d.onChange();
  }

  /** Shopping items (open and ticked) + open notes, in HA order. */
  notes(): { notes: Note[]; lists: { shopping: string | null; notes: string | null } } {
    this.#resubscribe(); // follows a change of the chosen lists in Admin (cheap when nothing changed)
    const pins = this.pins();
    const looks = this.looks();
    const out: Note[] = [];
    for (const it of this.items('shopping') ?? []) out.push({ id: it.uid, kind: 'shopping', text: it.summary, pinned: false, done: it.status === 'completed' });
    for (const it of this.items('note') ?? []) {
      if (it.status === 'completed') continue; // a post-it ticked in the HA app is gone from the wall
      out.push({ id: it.uid, kind: 'note', text: it.summary, pinned: pins.has(it.uid), done: false, look: looks.get(it.uid) ?? { ...AUTO_LOOK }, due: it.due ?? null });
    }
    const avail = (k: ListKind): string | null => (this.items(k) ? this.entity(k) : null);
    return { notes: out, lists: { shopping: avail('shopping'), notes: avail('note') } };
  }

  find(id: string): Note | null {
    return this.notes().notes.find((n) => n.id === id) ?? null;
  }

  #need(kind: ListKind, bit: number): string {
    const e = this.entity(kind);
    if (!e || !this.#d.ha?.connected) throw new TodoError(503, 'todo_unavailable');
    if (!(this.features(e) & bit)) throw new TodoError(409, 'todo_not_supported');
    return e;
  }

  async #call(service: 'add_item' | 'update_item' | 'remove_item' | 'remove_completed_items', entity: string, data: Record<string, unknown>): Promise<void> {
    try {
      await this.#d.ha!.callService('todo', service, data, entity);
    } catch (e) {
      this.#d.log.warn('todo call failed', { service, error: (e as Error).message });
      throw new TodoError(502, 'ha_error');
    }
  }

  /** Fresh items straight from HA (used after a write, before the push arrives). */
  async #reload(entity: string): Promise<TodoItem[]> {
    const r = (await this.#d.ha!.todoCommand('todo/item/list', { entity_id: entity })) as { items?: unknown };
    const items = parseItems(r?.items);
    this.#items.set(entity, items);
    return items;
  }

  async add(kind: ListKind, text: string, pinned: boolean, due: string | null = null): Promise<Note> {
    const e = this.#need(kind, TODO_CREATE);
    if (due && (kind !== 'note' || !(this.features(e) & TODO_DUE_DATE))) throw new TodoError(409, 'todo_not_supported');
    const before = new Set((await this.#reload(e)).map((i) => i.uid));
    if (before.size >= MAX_ITEMS) throw new TodoError(409, 'too_many');
    await this.#call('add_item', e, due ? { item: text, due_date: due } : { item: text });
    const added = (await this.#reload(e)).filter((i) => !before.has(i.uid) && oneLine(i.summary) === oneLine(text)).pop();
    if (!added) throw new TodoError(502, 'ha_error');
    if (pinned && kind === 'note') this.setPinned(added.uid, true);
    this.#d.onChange();
    return { id: added.uid, kind, text, pinned: pinned && kind === 'note', done: false, ...(kind === 'note' ? { look: { ...AUTO_LOOK }, due } : {}) };
  }

  setPinned(uid: string, pinned: boolean): void {
    if (pinned) this.#d.db.prepare('INSERT OR IGNORE INTO todo_pins (uid, created_at) VALUES (?, ?)').run(uid, new Date().toISOString());
    else this.#d.db.prepare('DELETE FROM todo_pins WHERE uid = ?').run(uid);
  }

  /** `next.due`: undefined = keep, null = clear, YYYY-MM-DD = set (post-its only; needs the list's due-date feature). */
  async update(note: Note, next: { kind: ListKind; text: string; pinned: boolean; due?: string | null }): Promise<Note> {
    if (next.kind !== note.kind) {
      // Moving between lists = add to the other one, then remove here (HA has no cross-list move).
      this.#need(note.kind, TODO_DELETE);
      const added = await this.add(next.kind, next.text, next.pinned, next.kind === 'note' ? (next.due ?? null) : null);
      await this.remove(note);
      return added;
    }
    const due = next.due === undefined ? (note.due ?? null) : next.due;
    const data: Record<string, unknown> = { item: note.id };
    if (next.text !== note.text) data.rename = next.text;
    if (note.kind === 'note' && due !== (note.due ?? null)) {
      const e = this.#need(note.kind, TODO_UPDATE);
      if (!(this.features(e) & TODO_DUE_DATE)) throw new TodoError(409, 'todo_not_supported');
      data.due_date = due; // null clears it (HA: due_date may be None on update_item)
    }
    if (Object.keys(data).length > 1) await this.#call('update_item', this.#need(note.kind, TODO_UPDATE), data);
    if (note.kind === 'note') this.setPinned(note.id, next.pinned);
    this.#d.onChange();
    return { ...note, text: next.text, pinned: note.kind === 'note' && next.pinned, ...(note.kind === 'note' ? { due } : {}) };
  }

  async toggle(note: Note): Promise<Note> {
    await this.#call('update_item', this.#need(note.kind, TODO_UPDATE), { item: note.id, status: note.done ? 'needs_action' : 'completed' });
    return { ...note, done: !note.done };
  }

  async remove(note: Note): Promise<void> {
    await this.#call('remove_item', this.#need(note.kind, TODO_DELETE), { item: [note.id] });
    this.setPinned(note.id, false);
    this.#d.onChange();
  }

  async clearDone(): Promise<void> {
    await this.#call('remove_completed_items', this.#need('shopping', TODO_DELETE), {});
  }

  /** Manual order (drag & drop): `ids` lists every item of the page; each list is reordered in HA. */
  async reorder(ids: string[]): Promise<boolean> {
    const current = this.notes().notes;
    if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.some((n) => n.id === id))) return false;
    for (const kind of ['shopping', 'note'] as const) {
      const wanted = ids.filter((id) => current.find((n) => n.id === id)!.kind === kind);
      const now = current.filter((n) => n.kind === kind).map((n) => n.id);
      if (wanted.every((id, i) => id === now[i])) continue;
      const e = this.#need(kind, TODO_MOVE);
      // HA moves one item after another; completed notes hidden from the wall keep their relative place.
      let prev: string | null = null;
      for (const uid of wanted) {
        try {
          await this.#d.ha!.todoCommand('todo/item/move', { entity_id: e, uid, previous_uid: prev });
        } catch (err) {
          this.#d.log.warn('todo move failed', { error: (err as Error).message });
          throw new TodoError(502, 'ha_error');
        }
        prev = uid;
      }
      await this.#reload(e);
    }
    this.#d.onChange();
    return true;
  }

  stop(): void {
    this.#stopped = true;
    for (const off of this.#subs.values()) off();
    this.#subs.clear();
  }
}
