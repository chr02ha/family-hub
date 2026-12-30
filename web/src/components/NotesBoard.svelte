<script lang="ts" module>
  // The post-it grid of the normal screen (columns, step, inner height), kept for full screen (which mounts its own board).
  let normalCols = 0;
  let normalUnit = 0;
  let normalRoom = 0;
</script>

<script lang="ts">
  import P from './P.svelte';
  import { TwoTap } from '../lib/confirm.svelte';
  import { full } from '../lib/fullscreen.svelte';
  import EmptyState from './EmptyState.svelte';
  import TitleButton from './TitleButton.svelte';
  import NotesSource from './NotesSource.svelte';
  import { titleEditable, titleOf } from '../lib/titles.svelte';
  // Shopping list + notes as post-its. Everyone ticks shopping items; in edit mode (PIN on the wall) items are
  // added, edited, pinned and deleted right here.
  // COMPLIANCE: short family texts; the UI hint asks not to write addresses or phone numbers.
  import { api } from '../lib/api';
  import { ag, loadAgenda, loadNotes, toggleShopping, type Note, type NoteLook } from '../lib/agenda.svelte';
  import { shortDate, t } from '../lib/i18n.svelte';
  import DatePicker from './DatePicker.svelte';
  import { flushSync } from 'svelte';
  import { ordered, sortable } from '../lib/sortable';
  import { app } from '../lib/store.svelte';
  import { placeNotes, readingOrder, type Box, type Rect } from '../lib/noteplace';
  import { mdiPencilOutline, mdiPinOutline, mdiResizeBottomRight, mdiTrashCanOutline } from '@mdi/js';

  // Free grid: one block per list: `shopping` (checklist) or `postits`.
  let { part = 'shopping' }: { part?: string } = $props();

  // Local order while dragging (edit mode), over all notes; null = the server's order.
  let order = $state<string[] | null>(null);
  const all = $derived(ordered(ag.notes, order));
  const shopping = $derived(all.filter((n) => n.kind === 'shopping'));
  const notes = $derived(all.filter((n) => n.kind === 'note'));
  // Each list keeps its own order in HA; the server takes every id (shopping first, then the post-its).
  const merge = (shop: string[], post: string[]): string[] => [...shop, ...post];
  async function saveOrder(ids: string[]): Promise<void> {
    try {
      await api('/admin/notes-order', { method: 'PUT', body: { ids } });
      await loadNotes();
    } catch {
      error = t('familyAdmin.saveError');
    } finally {
      order = null;
    }
  }

  // One inline editor at a time: a new item of a kind, or an existing note.
  let draft = $state<{ kind: Note['kind']; id: string | null; text: string; pinned: boolean; color: number | null; fold: boolean | null; due?: string | null } | null>(null);
  const armed = new TwoTap();

  // Post-it look: colour and fold are automatic from the HA uid (stable; about half the
  // notes get a fold) unless chosen in the editor. The size counts fine square steps (2-24 each way, null = 6 x 6),
  // changed with the corner handle in edit mode, and a note never gets smaller than its text: every step is measured
  // in the page before it is kept. Stored locally by uid (PUT /admin/notes/:uid/look).
  const hash = (id: string): number => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  const AUTO: NoteLook = { color: null, fold: null, w: null, h: null };
  const STEP_REM = 2.8; // smallest grid step; the real step stretches so whole steps fill the block
  const GAP_REM = 1.2;
  const MIN = 2;
  const MAX = 24;
  const DEF = 6;
  const colorOf = (id: string, l: { color: number | null }): number => l.color ?? (hash(id) % 4) + 1;
  const foldOf = (id: string, l: { fold: boolean | null }): boolean => l.fold ?? Math.floor(hash(id) / 4) % 2 === 0;
  const COLORS = [1, 2, 3, 4, 5, 6];

  // Square steps: as many columns of at least STEP_REM as fit, rows as tall as a column is wide. Measured, because
  // CSS cannot make auto-fill rows square.
  let cols = $state(12);
  let unit = $state(0);
  let gapPx = $state(0);
  // Full screen: the notes keep the column count of the normal screen (so they cover the same share of the block's
  // width; scaling only the smallest step would leave a strip because the gap and the whole-step rounding do not
  // scale), and the step is capped by the height
  // and the rows stretch with the block's height (steps are no longer square there), so the same arrangement covers
  // the same share of the block both ways.
  let measured: HTMLElement | null = null;
  let room = $state(0); // inner height of the block (px)
  let minUnit = 0;
  function recalc(): void {
    const el = measured;
    if (!el) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const cs = getComputedStyle(el);
    const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const gap = GAP_REM * rem;
    const fit = (k: number): number => Math.max(MIN, Math.floor((w + gap) / (STEP_REM * k * rem + gap)));
    if (full.on) cols = normalCols || fit(full.k);
    else normalCols = cols = fit(1);
    gapPx = gap;
    minUnit = STEP_REM * rem;
    room = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    unit = Math.max(0, Math.floor((w - gap * (cols - 1)) / cols));
    if (!full.on) ((normalUnit = unit), (normalRoom = room));
  }
  const measure = (el: HTMLElement): { destroy: () => void } => {
    measured = el;
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return { destroy: () => ((measured = null), ro.disconnect()) };
  };
  $effect(() => {
    void full.k;
    void full.on;
    recalc();
  });
  let resizing = $state<{ id: string; w: number; h: number } | null>(null);
  /** Current size in steps (live while resizing), never wider than the block. */
  const sizeOf = (n: Note): { w: number; h: number } => {
    const r = resizing?.id === n.id ? resizing : { w: n.look?.w ?? DEF, h: n.look?.h ?? DEF };
    return { w: Math.min(cols, r.w), h: r.h };
  };
  /** The open editor needs room for its controls: the whole block width, at least 8 steps tall. */
  const EDIT_H = 8;

  // Free placement: every post-it has a top-left step (stored, or automatic = first free
  // spot), notes never overlap and fill the holes, so only the small step gap stays between them. The note being moved
  // or resized goes first: it keeps its spot and the others step aside (live, like the screen grid).
  // The note being moved or resized (its spot while resizing), kept until the places are stored, so the notes it
  // pushed do not jump back in between.
  let moving = $state<{ id: string; x: number; y: number } | null>(null);
  const NEW = '__new';
  const places = $derived.by((): Map<string, Rect> => {
    const lead = moving?.id ?? null;
    const boxes: Box[] = notes.map((n) => {
      const z = sizeOf(n);
      const at = moving?.id === n.id ? moving : { x: n.look?.x ?? null, y: n.look?.y ?? null };
      return { id: n.id, w: z.w, h: z.h, x: at.x, y: at.y };
    });
    // The lead first, then the placed notes top to bottom (so the higher one keeps its spot), then the automatic
    // ones in list order (stable sort).
    const rank = (b: Box): number => (b.id === lead ? 0 : b.x !== null ? 1 : 2);
    const sorted = [...boxes].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? a.y! - b.y! || a.x! - b.x! : 0));
    const base = placeNotes(sorted, cols);
    if (!draft || draft.kind !== 'note') return base;
    // The open editor takes the whole width at its note's row (a new note: at the top); the others move below it.
    const id = draft.id ?? NEW;
    const at = draft.id ? base.get(draft.id) : null;
    const h = Math.max(EDIT_H, at?.h ?? 0);
    const rest = sorted.filter((b) => b.id !== id).map((b) => { const r = base.get(b.id)!; return { ...b, x: r.x, y: r.y }; });
    return placeNotes([{ id, w: cols, h, x: 0, y: at?.y ?? 0 }, ...rest], cols);
  });
  /** Row height: the column step (square), in full screen the normal row pitch stretched like the block's height. */
  const rowUnit = $derived.by((): number => {
    if (!full.on || !unit || !normalUnit || normalRoom <= 0 || room <= 0) return unit;
    return Math.max(Math.floor(minUnit), Math.floor(((normalUnit + gapPx) * (room + gapPx)) / (normalRoom + gapPx) - gapPx));
  });
  const areaOf = (id: string): { col: string; row: string } => {
    const r = places.get(id);
    return r ? { col: `${r.x + 1} / span ${r.w}`, row: `${r.y + 1} / span ${r.h}` } : { col: 'auto', row: 'auto' };
  };

  /** After a move or a resize: store every place that changed, and keep HA's order = reading order (phones, readers). */
  async function savePlaces(): Promise<void> {
    const now = places;
    const changed = notes.filter((n) => { const r = now.get(n.id); return r && (r.x !== (n.look?.x ?? null) || r.y !== (n.look?.y ?? null)); });
    const list = changed.map((n) => ({ id: n.id, x: now.get(n.id)!.x, y: now.get(n.id)!.y }));
    for (const n of changed) n.look = { ...(n.look ?? AUTO), x: now.get(n.id)!.x, y: now.get(n.id)!.y }; // optimistic
    moving = null;
    try {
      if (list.length) await api('/admin/notes-places', { method: 'PUT', body: { places: list } });
      const reading = readingOrder(new Map(notes.map((n) => [n.id, now.get(n.id)!])));
      if (reading.join() !== notes.map((n) => n.id).join()) await saveOrder(merge(shopping.map((n) => n.id), reading));
      else await loadNotes();
    } catch {
      error = t('familyAdmin.saveError');
      await loadNotes();
    }
  }

  // Move: drag the grip (snaps to steps; the list scrolls near its edges) or the arrow keys on it.
  function moveDown(e: PointerEvent, n: Note): void {
    if (e.button > 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const li = handle.closest('li')!;
    const ul = li.closest('ul')!;
    const box = li.getBoundingClientRect();
    const dx = e.clientX - box.left;
    const dy = e.clientY - box.top;
    const pid = e.pointerId;
    const start = places.get(n.id);
    if (!start) return;
    moving = { id: n.id, x: start.x, y: start.y };
    const step = unit + gapPx;
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid || step <= 0) return;
      const u = ul.getBoundingClientRect();
      const cs = getComputedStyle(ul);
      if (ev.clientY > u.bottom - 40) ul.scrollTop += 16;
      else if (ev.clientY < u.top + 40) ul.scrollTop -= 16;
      const ox = u.left + parseFloat(cs.paddingLeft) - ul.scrollLeft;
      const oy = u.top + parseFloat(cs.paddingTop) - ul.scrollTop;
      const x = Math.max(0, Math.min(cols - start.w, Math.round((ev.clientX - dx - ox) / step)));
      const y = Math.max(0, Math.round((ev.clientY - dy - oy) / step));
      if (moving && (x !== moving.x || y !== moving.y)) moving = { id: n.id, x, y };
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (moving && (moving.x !== start.x || moving.y !== start.y)) void savePlaces();
      else moving = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function moveKey(e: KeyboardEvent, n: Note): void {
    const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    const r = places.get(n.id);
    if (!d || !r) return;
    e.preventDefault();
    // Notes rise by themselves (gravity up), so down jumps below the note's own bottom (it swaps with the one under it).
    const x = Math.max(0, Math.min(cols - r.w, r.x + d[0]!));
    const y = d[1]! > 0 ? r.y + r.h : Math.max(0, r.y + d[1]!);
    if (x === r.x && y === r.y) return;
    moving = { id: n.id, x, y };
    void savePlaces();
  }
  /** Handwriting grows on big notes only (small ones keep the base size, so the text decides how small they get). */
  const handSize = (z: { w: number; h: number }): string => (Math.min(z.w, z.h) >= 18 ? '4.2rem' : Math.min(z.w, z.h) >= 12 ? '3.4rem' : '2.5rem');

  /** Does the text fit its note as rendered now? Long words must not be broken to fit (checked without wrapping). */
  function fits(li: Element | null): boolean {
    const p = li?.querySelector<HTMLElement>('.ptext');
    if (!p) return true;
    const tall = p.scrollHeight <= p.clientHeight + 1;
    p.style.overflowWrap = 'normal';
    const wide = p.scrollWidth <= p.clientWidth + 1;
    p.style.overflowWrap = '';
    return tall && wide;
  }
  /** Try sizes in order, rendering each synchronously; keep the first one the text fits in. */
  function firstFitting(li: Element, id: string, tries: Array<{ w: number; h: number }>): { w: number; h: number } | null {
    for (const z of tries) {
      flushSync(() => (resizing = { id, ...z }));
      if (fits(li)) return z;
    }
    return null;
  }
  const clampW = (w: number): number => Math.min(MAX, cols, Math.max(MIN, w));
  const clampH = (h: number): number => Math.min(MAX, Math.max(MIN, h));

  async function saveLook(id: string, l: NoteLook, reload = true): Promise<void> {
    const n = ag.notes.find((x) => x.id === id);
    if (n) n.look = { ...l }; // optimistic: a second key press builds on this one
    try {
      // x / y only when known (missing = the server keeps the stored place).
      const at = l.x !== undefined && l.y !== undefined ? { x: l.x, y: l.y } : {};
      await api(`/admin/notes/${encodeURIComponent(id)}/look`, { method: 'PUT', body: { color: l.color, fold: l.fold, w: l.w, h: l.h, ...at } });
      if (reload) await loadNotes();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }

  // Resize: drag the bottom-right handle (snaps to steps) or use the arrow keys on it. A step the text does not fit
  // in is refused; while dragging, the note slides along the limit (keeps the width or the height that still fits).
  function resizeDown(e: PointerEvent, n: Note): void {
    if (e.button > 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const li = handle.closest('li')!;
    const box = li.getBoundingClientRect();
    const pid = e.pointerId;
    const l = n.look ?? AUTO;
    const start = sizeOf(n);
    const at = places.get(n.id);
    if (at) moving = { id: n.id, x: at.x, y: at.y };
    let last = start;
    resizing = { id: n.id, ...start };
    const step = unit + gapPx;
    // On window (like lib/sortable.ts): pointer capture is lost when the note re-renders mid-drag.
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid || step <= 0) return;
      const w = clampW(Math.round((ev.clientX - box.left + gapPx) / step));
      const h = clampH(Math.round((ev.clientY - box.top + gapPx) / step));
      if (w === last.w && h === last.h) return;
      last = firstFitting(li, n.id, [{ w, h }, { w, h: last.h }, { w: last.w, h }]) ?? last;
      flushSync(() => (resizing = { id: n.id, ...last }));
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (last.w !== start.w || last.h !== start.h) {
        // The note keeps the lead (and its spot) until every place the others moved to is stored.
        resizing = null;
        void saveLook(n.id, { ...l, w: last.w, h: last.h }, false).then(savePlaces);
      } else {
        resizing = null;
        moving = null;
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function resizeKey(e: KeyboardEvent, n: Note): void {
    const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const li = (e.currentTarget as HTMLElement).closest('li')!;
    const cur = sizeOf(n);
    const next = { w: clampW(cur.w + d[0]!), h: clampH(cur.h + d[1]!) };
    if (next.w === cur.w && next.h === cur.h) return;
    const at = places.get(n.id);
    if (at) moving = { id: n.id, x: at.x, y: at.y };
    const ok = firstFitting(li, n.id, [next]);
    resizing = null;
    if (!ok) moving = null;
    if (ok) void saveLook(n.id, { ...(n.look ?? AUTO), ...ok }, false).then(savePlaces);
  }
  /** Tap a post-it in edit mode: its editor (text, colour, fold, pin, delete). */
  const openEditor = (n: Note): void => {
    draft = { kind: n.kind, id: n.id, text: n.text, pinned: n.pinned, color: n.look?.color ?? null, fold: n.look?.fold ?? null, due: n.due ?? null };
    armed.reset();
  };
  let error = $state('');

  $effect(() => {
    if (!app.editing) {
      draft = null;
      armed.reset();
    }
  });

  const focus = (el: HTMLInputElement | HTMLTextAreaElement): void => {
    requestAnimationFrame(() => {
      el.focus(); // opens the on-screen keyboard on the wall
      // A post-it editor low in the list would sit under that keyboard: bring it to the top (the list gets extra room
      // at the bottom while the keyboard is open, see .postits below).
      requestAnimationFrame(() => el.closest('.postit')?.scrollIntoView({ block: 'start' }));
    });
  };
  async function after(): Promise<void> {
    draft = null;
    armed.reset();
    error = '';
    await Promise.all([loadNotes(), loadAgenda()]); // pinned notes also show on the agenda
  }
  async function save(): Promise<void> {
    if (!draft || !draft.text.trim()) return;
    const body: Record<string, unknown> = { kind: draft.kind, text: draft.text.trim(), pinned: draft.pinned };
    if (draft.kind === 'note') {
      const before = draft.id === null ? null : (ag.notes.find((x) => x.id === draft?.id)?.due ?? null);
      if ((draft.due ?? null) !== before) body.due = draft.due ?? null; // only sent when it changed (lists without due dates)
    }
    const d = draft;
    try {
      const saved =
        d.id === null
          ? await api<Note>('/admin/notes', { method: 'POST', body })
          : await api<Note>(`/admin/notes/${encodeURIComponent(d.id)}`, { method: 'PATCH', body });
      // Colour / fold chosen in the editor (post-its only; the size stays as it was).
      const old = saved.look ?? AUTO;
      if (saved.kind === 'note' && (old.color !== d.color || old.fold !== d.fold)) {
        await api(`/admin/notes/${encodeURIComponent(saved.id)}/look`, { method: 'PUT', body: { ...old, color: d.color, fold: d.fold } });
      }
      await after();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  async function remove(n: Note): Promise<void> {
    if (!armed.confirm(n.id)) return;
    try {
      await api(`/admin/notes/${encodeURIComponent(n.id)}`, { method: 'DELETE' });
      await after();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  // While typing a new shopping item, the ticked ones that match are offered: a tap puts one back on the
  // list (unticks it in HA) instead of adding a duplicate. Only items already in the HA list; nothing new is stored.
  const plain = (x: string): string => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const suggestions = $derived.by(() => {
    if (draft?.kind !== 'shopping' || draft.id !== null) return [];
    const q = plain(draft.text);
    return shopping.filter((n) => n.done && (!q || plain(n.text).includes(q))).slice(0, 6);
  });
  async function revive(n: Note): Promise<void> {
    await toggleShopping(n);
    draft = null;
  }

  // A post-it "until" day; after it the note fades (it stays until someone removes it).
  const today = $derived(new Intl.DateTimeFormat('en-CA', { timeZone: app.settings.time_zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(app.now)); // machine key
  function dueText(d: string): string {
    if (d === today) return t('notes.dueToday');
    if (d < today) return t('notes.duePast');
    const diff = Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    if (diff === 1) return t('notes.dueTomorrow');
    // Within a week the weekday ("until Thu"), later the date ("until 24 Dec"); family language, never en-US.
    const day = diff < 7 ? new Intl.DateTimeFormat(app.settings.language, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)) : shortDate(d);
    return t('notes.dueUntil', { day });
  }

  async function clearDone(): Promise<void> {
    if (!armed.confirm('done')) return;
    error = '';
    try {
      await api('/admin/notes/clear-done', { method: 'POST', body: {} });
      await after();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  async function togglePin(n: Note): Promise<void> {
    try {
      await api(`/admin/notes/${encodeURIComponent(n.id)}`, { method: 'PATCH', body: { pinned: !n.pinned } });
      await after();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') void save();
    if (e.key === 'Escape') draft = null;
  };
  // Block titles (edit mode pencil): the family's names for the two lists, or hidden (the add buttons stay).
  const shopTitle = $derived(titleOf('notes.shopping'));
  const noteTitle = $derived(titleOf('notes.postits'));
</script>

{#snippet editor()}
  {#if draft}
    <svelte:element this={draft.kind === 'note' ? 'div' : 'li'} class="editor" class:stack={draft.kind === 'note'}>
      {#if draft.kind === 'note'}
        <textarea class="fh-input" data-multiline maxlength="140" rows="3" bind:value={draft.text} use:focus aria-label={t('agendaAdmin.noteText')}></textarea>
      {:else}
        <input class="fh-input" maxlength="140" bind:value={draft.text} use:focus onkeydown={onKey} autocomplete="off" aria-label={t('agendaAdmin.noteText')} />
        {#if suggestions.length}
          <div class="sugg" role="group" aria-label={t('notes.again')}>
            {#each suggestions as sg (sg.id)}
              <button type="button" class="chip" onclick={() => revive(sg)} aria-label={t('notes.againItem', { text: sg.text })}>↺ {sg.text}</button>
            {/each}
          </div>
        {/if}
      {/if}
      {#if draft.kind === 'note'}
        {@const did = draft.id ?? ''}
        <div class="look" role="group" aria-label={t('notes.color')}>
          <button type="button" class="sw auto" class:on={draft.color === null} aria-pressed={draft.color === null} onclick={() => draft && (draft.color = null)}>{t('notes.colorAuto')}</button>
          {#each COLORS as c (c)}
            <button type="button" class="sw c{c}" class:on={draft.color === c} aria-pressed={draft.color === c} aria-label={t(`notes.color${c}`)} onclick={() => draft && (draft.color = c)}></button>
          {/each}
        </div>
        {@const folded = foldOf(did, draft)}
        <button type="button" class="fh-btn" class:on={folded} aria-pressed={folded} onclick={() => draft && (draft.fold = !folded)}>{t('notes.fold')}</button>
        <button type="button" class="fh-btn" class:on={draft.pinned} aria-pressed={draft.pinned} onclick={() => draft && (draft.pinned = !draft.pinned)} aria-label={t('agendaAdmin.pinned')}><P d={mdiPinOutline} size="1.4rem" /></button>
        <button type="button" class="fh-btn" class:on={!!draft.due} aria-pressed={!!draft.due} onclick={() => draft && (draft.due = draft.due ? null : today)}>{t('notes.due')}</button>
        {#if draft.due}
          <div class="duepick"><DatePicker bind:value={() => draft?.due ?? today, (v) => draft && (draft.due = v)} label={t('notes.due')} /></div>
        {/if}
        {@const cur = draft.id === null ? null : notes.find((x) => x.id === draft?.id)}
        {#if cur}
          <button type="button" class="fh-btn tool danger" class:armed={armed.is(cur.id)} onclick={() => remove(cur)} aria-label={t('familyAdmin.delete')}>{#if armed.is(cur.id)}{t('edit.sure')}{:else}<P d={mdiTrashCanOutline} size="1.4rem" />{/if}</button>
        {/if}
      {/if}
      <button type="button" class="fh-btn primary" disabled={!draft.text.trim()} onclick={save}>{t('familyAdmin.save')}</button>
      <button type="button" class="fh-btn" onclick={() => (draft = null)} aria-label={t('familyAdmin.cancel')}>✕</button>
    </svelte:element>
  {/if}
{/snippet}

{#snippet tools(n: Note)}
  {#if app.editing}
    {#if n.kind === 'note'}
      <button type="button" class="rb" class:on={n.pinned} aria-pressed={n.pinned} onclick={() => togglePin(n)} aria-label={t('agendaAdmin.pinned')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiPinOutline} fill="currentColor" /></svg>
      </button>
    {/if}
    <!-- Round icon buttons like every other item pencil; delete takes two taps (filled red = armed). -->
    <button type="button" class="rb" onclick={() => (draft = { kind: n.kind, id: n.id, text: n.text, pinned: n.pinned, color: n.look?.color ?? null, fold: n.look?.fold ?? null })} aria-label={t('familyAdmin.edit')} title={t('familyAdmin.edit')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiPencilOutline} fill="currentColor" /></svg>
    </button>
    <button type="button" class="rb del" class:armed={armed.is(n.id)} onclick={() => remove(n)}
      aria-label={armed.is(n.id) ? t('edit.sure') : t('familyAdmin.delete')} title={armed.is(n.id) ? t('edit.sure') : t('familyAdmin.delete')}>
      {#if armed.is(n.id)}{t('edit.sure')}{:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiTrashCanOutline} fill="currentColor" /></svg>{/if}
    </button>
  {/if}
{/snippet}

{#if error}<p class="fh-err" role="alert">{error}</p>{/if}
{#if part === 'shopping'}
  <section class="col">
    <header>
      {#if shopTitle.show || titleEditable()}<h2 class="block-title" class:name-off={!shopTitle.show}>{shopTitle.text}</h2>{/if}
      {#if titleEditable()}<TitleButton id="notes.shopping" />{/if}
      {#if !ag.lists.shopping}<p class="fh-note missing">{t('notes.noList')}</p>{/if}
      {#if app.editing}
        <span class="actions">
          {#if shopping.some((n) => n.done)}<button type="button" class="fh-btn" class:danger={armed.is('done')} class:armed={armed.is('done')} onclick={clearDone}>{armed.is('done') ? t('familyAdmin.deleteConfirm') : t('agendaAdmin.clearDone')}</button>{/if}
          <button type="button" class="fh-btn primary" onclick={() => (draft = { kind: 'shopping', id: null, text: '', pinned: false, color: null, fold: null })}>+ {t('edit.add')}</button>
        </span>
      {/if}
    </header>
    <ul
      class="list"
      use:sortable={{
        enabled: app.editing && !draft,
        ids: shopping.map((n) => n.id),
        onchange: (ids) => (order = merge(ids, notes.map((n) => n.id))),
        ondrop: (ids) => saveOrder(merge(ids, notes.map((n) => n.id))),
      }}
    >
      {#if draft?.kind === 'shopping' && draft.id === null}{@render editor()}{/if}
      {#each shopping as n (n.id)}
        {#if draft?.id === n.id}
          {@render editor()}
        {:else}
          <li class="row" data-sort-id={n.id}>
            {#if app.editing}<button type="button" class="sort-handle" data-sort-handle aria-label={t('edit.drag', { name: n.text })}>⠿</button>{/if}
            <button type="button" class="item" class:done={n.done} aria-pressed={n.done} onclick={() => toggleShopping(n)}>
              <span class="box" aria-hidden="true">{n.done ? '✓' : ''}</span>
              <span class="text">{n.text}</span>
            </button>
            {@render tools(n)}
          </li>
        {/if}
      {:else}
        {#if !draft}<li class="freeli"><EmptyState text={t('notes.shoppingEmpty')} icon="mdi:cart-outline" action onadd={() => (draft = { kind: 'shopping', id: null, text: '', pinned: false, color: null, fold: null })} /></li>{/if}
      {/each}
    </ul>
  </section>
{:else}
  <section class="col">
    <header>
      {#if noteTitle.show || titleEditable()}<h2 class="block-title" class:name-off={!noteTitle.show}>{noteTitle.text}</h2>{/if}
      {#if titleEditable()}<TitleButton id="notes.postits" />{/if}
      {#if !ag.lists.notes}<p class="fh-note missing">{t('notes.noList')}</p>{/if}
      {#if titleEditable() && app.full}<NotesSource />{/if}
      {#if app.editing}<button type="button" class="fh-btn primary" onclick={() => (draft = { kind: 'note', id: null, text: '', pinned: false, color: null, fold: null })}>+ {t('edit.add')}</button>{/if}
    </header>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling list must take focus: WCAG 2.1.1, axe scrollable-region-focusable) -->
    <ul
      class="postits"
      tabindex="0"
      aria-label={noteTitle.text}
      use:measure
      style:--cols={cols}
      style:--unit={unit ? `${unit}px` : '2.8rem'}
      style:--row={rowUnit ? `${rowUnit}px` : '2.8rem'}
    >
      {#if draft?.kind === 'note' && draft.id === null}
        <li class="postit c{draft.color ?? 1} editing" class:fold={draft.fold === true} style:grid-column={areaOf(NEW).col} style:grid-row={areaOf(NEW).row}>{@render editor()}</li>
      {/if}
      {#each notes as n (n.id)}
        {@const l = n.look ?? AUTO}
        {@const z = sizeOf(n)}
        {@const editingThis = draft?.id === n.id}
        <li
          class="postit c{editingThis && draft ? colorOf(n.id, draft) : colorOf(n.id, l)}"
          class:fold={editingThis && draft ? foldOf(n.id, draft) : foldOf(n.id, l)}
          class:editing={editingThis}
          class:resizing={resizing?.id === n.id}
          class:moving={moving?.id === n.id && !resizing}
          class:overdue={!!n.due && n.due < today && !editingThis}
          style:grid-column={areaOf(n.id).col}
          style:grid-row={areaOf(n.id).row}
          style:--hand={handSize(z)}
          data-sort-id={n.id}
        >
          {#if draft?.id === n.id}
            {@render editor()}
          {:else}
            {#if n.pinned}
              <!-- A drawn push pin (head with a highlight, needle, shadow on the paper); colours from tokens. -->
              <span class="pinmark" role="img" aria-label={t('agendaAdmin.pinned')}>
                <svg viewBox="0 0 40 46" aria-hidden="true">
                  <ellipse class="pshadow" cx="27" cy="41" rx="7" ry="2.6" />
                  <path class="pneedle" d="M20 24 L25.5 40" />
                  <circle class="phead" cx="20" cy="14" r="11" />
                  <ellipse class="phi" cx="16" cy="10" rx="4" ry="3" />
                </svg>
              </span>
            {/if}
            {#if app.editing}
              <!-- Edit mode: the note itself opens its editor (pin, colour, fold, delete live there, so even the
                   smallest note keeps only two handles). -->
              <button type="button" class="ptext" onclick={() => openEditor(n)}>{n.text}</button>
              <button
                type="button"
                class="sort-handle phandle"
                data-noswipe
                aria-label={t('notes.move', { name: n.text })}
                onpointerdown={(e) => moveDown(e, n)}
                onkeydown={(e) => moveKey(e, n)}
              >⠿</button>
              <button
                type="button"
                class="presize"
                data-noswipe
                aria-label={t('notes.resize', { name: n.text, w: z.w, h: z.h })}
                onpointerdown={(e) => resizeDown(e, n)}
                onkeydown={(e) => resizeKey(e, n)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiResizeBottomRight} fill="currentColor" /></svg>
              </button>
            {:else}
              <p class="ptext">{n.text}</p>
            {/if}
            {#if n.due}<span class="duebadge" class:past={n.due < today}>{dueText(n.due)}</span>{/if}
          {/if}
        </li>
      {:else}
        {#if !draft}<li class="freeli"><EmptyState text={t('notes.notesEmpty')} icon="mdi:note-outline" action onadd={() => (draft = { kind: 'note', id: null, text: '', pinned: false, color: null, fold: null })} /></li>{/if}
      {/each}
    </ul>
  </section>
{/if}

<style>
  .col {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    min-height: 0;
  }
  /* A narrow block wraps the edit buttons under the title instead of squeezing both (title never breaks). */
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
  }
  /* The title pencil sits next to the title; the add buttons stay on the right. */
  header > .actions,
  header > :global(.fh-btn.primary) {
    margin-left: auto;
  }
  header > :global(.sel) {
    margin-left: auto;
  }
  header > :global(.sel) + :global(.fh-btn.primary) {
    margin-left: 0;
  }
  header .fh-btn {
    white-space: nowrap;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .row,
  .editor {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .editor .fh-input {
    flex: 1;
    min-width: 0;
  }
  .item {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 1rem;
    min-height: var(--tap-md);
    padding: 0.4rem 1rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-md);
    background: var(--paper);
    color: var(--ink);
    text-align: left;
    font: inherit;
  }
  .box {
    width: 2.4rem;
    height: 2.4rem;
    display: grid;
    place-items: center;
    flex: none;
    border: 0.18rem solid var(--ink-soft);
    border-radius: var(--r-sm);
    font-weight: 800;
  }
  .text {
    font-size: var(--fs-md);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .done .text {
    text-decoration: line-through;
    color: var(--ink-soft);
  }
  .done .box {
    border-color: var(--ok);
    background: var(--ok);
    color: var(--paper);
  }
  /* Post-its: a grid of small square steps (measured in the script); each note spans w x h steps. No rotation:
     rotated text renders soft on the Pi. */
  .postits {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    list-style: none;
    margin: 0;
    padding: 0.2rem 0.4rem 0.8rem 0.2rem;
    display: grid;
    grid-template-columns: repeat(var(--cols, 12), var(--unit, 2.8rem));
    grid-auto-rows: var(--row, var(--unit, 2.8rem));
    gap: 1.2rem;
    align-content: start;
  }
  :global(html.kb-open) .postits {
    padding-bottom: 60vh;
  }
  /* Real post-its: square, nearly sharp corners, a darker glue band on top, one faint
     fold, the bottom lifted (lighter, with a shadow under its two corners), handwriting. Gradients and two shadow
     pseudo-elements only: no filters, the text itself is never transformed, so it stays sharp on the Pi.
     Each colour folds at another angle (--f1), so neighbouring notes do not look stamped. */
  .postit {
    --f1: 158deg;
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 1.2rem 1.1rem 0.8rem;
    border-radius: 0.15rem 0.15rem 0.4rem 0.4rem;
    color: var(--note-ink);
    background-color: var(--note);
    background-image:
      linear-gradient(to bottom, var(--note-band) 0 13%, transparent 19%),
      linear-gradient(to bottom, transparent 55%, var(--crease-hi) 100%);
    box-shadow: var(--shadow-note);
  }
  /* The fold (about half the notes by default, or as chosen). */
  .postit.fold {
    background-image:
      linear-gradient(to bottom, var(--note-band) 0 13%, transparent 19%),
      linear-gradient(to bottom, transparent 55%, var(--crease-hi) 100%),
      linear-gradient(var(--f1), transparent 0 45%, var(--crease-lo) 49.6%, transparent 50.4%, transparent 100%);
  }
  .postit.moving {
    z-index: 2;
    box-shadow: var(--shadow);
  }
  .postit.resizing {
    outline: 0.25rem dashed var(--danger);
    outline-offset: 0.3rem;
  }
  /* Shadow under the lifted bottom corners (behind the note). */
  .postit::before,
  .postit::after {
    content: '';
    position: absolute;
    z-index: -1;
    bottom: 0.8rem;
    width: 46%;
    height: 30%;
    box-shadow: 0 1.1rem 1rem var(--note-curl);
  }
  .postit::before {
    left: 0.5rem;
    transform: skewX(-8deg) rotate(-3.5deg);
  }
  .postit::after {
    right: 0.5rem;
    transform: skewX(8deg) rotate(3.5deg);
  }
  .c1 { --note: var(--note-1); }
  .c2 { --note: var(--note-2); --f1: 172deg; }
  .c3 { --note: var(--note-3); --f1: 146deg; }
  .c4 { --note: var(--note-4); --f1: 165deg; }
  .c5 { --note: var(--note-5); --f1: 152deg; }
  .c6 { --note: var(--note-6); --f1: 168deg; }
  /* Inside the note (not above its top edge, which the scrolling list would cut on the top row).
     Centered with margin auto, never a fractional translate. */
  .pinmark {
    position: absolute;
    top: 0.1rem;
    left: 0;
    right: 0;
    width: var(--tap);
    height: var(--tap-md);
    margin: 0 auto;
  }
  .pinmark svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .pshadow { fill: var(--pin-shadow); }
  .pneedle { stroke: var(--pin-metal); stroke-width: 2.4; stroke-linecap: round; }
  .phead { fill: var(--pin-head); }
  .phi { fill: var(--pin-head-hi); opacity: 0.8; }
  .postit:has(.pinmark) {
    padding-top: 4.4rem;
  }
  .ptext {
    flex: 1;
    margin: 0;
    font-family: var(--font-hand);
    font-weight: 500;
    font-size: var(--hand, 2.5rem);
    line-height: 1.05;
    white-space: pre-line;
    overflow-wrap: anywhere;
    min-height: 0;
    overflow: hidden;
  }
  /* A button centres its content vertically; as a flex column the text starts at the top, as outside edit mode. */
  button.ptext {
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  /* Bottom-right corner: drag to resize (steps; never smaller than the text), arrow keys too. Both handles sit over
     the note (the text keeps the same layout as outside edit mode, so the size measured here is the real one);
     3.1rem = 50 px at 1920x1200, and two of them fit the smallest note (2 steps). */
  .presize {
    position: absolute;
    right: 0.2rem;
    bottom: 0.2rem;
    width: 3.1rem;
    height: 3.1rem;
    display: grid;
    place-items: center;
    padding: 0.5rem;
    border: 0.12rem solid color-mix(in srgb, var(--note-ink) 35%, transparent);
    border-radius: var(--r-sm);
    background: var(--note);
    color: var(--note-ink);
    touch-action: none;
    cursor: nwse-resize;
  }
  .presize svg {
    width: 100%;
    height: 100%;
  }
  .look {
    flex: 1 1 100%;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .sw {
    width: var(--tap-md);
    height: var(--tap-md);
    border: 0.15rem solid color-mix(in srgb, var(--note-ink) 30%, transparent);
    border-radius: 0.4rem;
    background: var(--note);
    box-shadow: var(--shadow-note);
  }
  .sw.auto {
    width: auto;
    padding: 0 0.8rem;
    background: color-mix(in srgb, var(--paper) 70%, transparent);
    color: var(--note-ink);
    font: inherit;
    font-weight: 600;
  }
  .sw.on {
    outline: 0.3rem solid var(--note-ink);
    outline-offset: 0.15rem;
  }
  .postit .phandle {
    position: absolute;
    top: 0.2rem;
    right: 0.2rem;
    width: 3.1rem;
    min-width: 3.1rem;
    height: 3.1rem;
    min-height: 3.1rem;
    padding: 0;
    background: var(--note);
    color: var(--note-ink);
    border-color: color-mix(in srgb, var(--note-ink) 35%, transparent);
  }
  .editor.stack :global(.fh-btn:not(.primary)) {
    color: var(--note-ink);
    border-color: color-mix(in srgb, var(--note-ink) 35%, transparent);
  }
  .editor.stack {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .editor.stack textarea {
    flex: 1 1 100%;
    resize: none;
    font-family: var(--font-hand);
    font-size: var(--fs-xl);
    line-height: 1.1;
    background: color-mix(in srgb, var(--paper) 70%, transparent);
  }
  .rb {
    flex: none;
    align-self: center;
    width: var(--tap-sm);
    height: var(--tap-sm);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0.12rem solid var(--ink);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
  }
  .rb svg {
    width: 1.5rem;
    height: 1.5rem;
  }
  .rb.on {
    background: var(--ink);
    color: var(--paper);
  }
  .rb.del {
    border-color: var(--danger);
    color: var(--danger);
  }
  .rb.del.armed {
    width: auto;
    min-width: var(--tap-sm);
    padding: 0 var(--sp-2);
    border-radius: var(--r-lg);
    background: var(--danger);
    color: var(--paper);
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  /* The empty state spans the whole list (one post-it grid cell would squeeze it into a narrow column). */
  .freeli {
    grid-column: 1 / -1;
    grid-row: span 4; /* post-it rows are one 2.8rem step each */
    list-style: none;
    aspect-ratio: auto;
    width: auto;
    height: auto;
    background: none;
    box-shadow: none;
  }
  /* Below the input and its buttons (last in the wrapping row). */
  .sugg {
    order: 9;
    flex-basis: 100%;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .chip {
    min-height: var(--tap);
    padding: 0 1.2rem;
    border: 0.12rem dashed var(--rule);
    border-radius: var(--r-md);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-weight: 600;
  }
  .duepick {
    flex-basis: 100%;
  }
  /* "Until" day: a small label at the bottom of the note; after the day the note fades. */
  .duebadge {
    position: absolute;
    left: 1rem;
    bottom: 0.8rem;
    padding: 0.2rem 0.7rem;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--ink) 10%, transparent);
    color: var(--ink);
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  .duebadge.past {
    background: var(--ink);
    color: var(--paper);
  }
  .postit.overdue {
    opacity: 0.55;
  }
</style>
