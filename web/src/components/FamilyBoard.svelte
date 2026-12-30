<script lang="ts">
  import P from './P.svelte';
  import { mdiTimerSandEmpty } from '@mdi/js';
  import EmptyState from './EmptyState.svelte';
  import TitleButton from './TitleButton.svelte';
  import { titleEditable, titleOf } from '../lib/titles.svelte';
  import { PART_ORDER, columnsFor, fam, loadFamily, tick, undoLastTick, type BoardChore, type BoardMember, type Part } from '../lib/family.svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { reorderSubset } from '../lib/layout.svelte';
  import { ordered, sortable } from '../lib/sortable';
  import { app } from '../lib/store.svelte';
  import ChoreButton from './ChoreButton.svelte';
  import MemberCard from './MemberCard.svelte';
  import HistorySheet from './HistorySheet.svelte';
  import { mdiChevronDown, mdiChevronRight } from '@mdi/js';

  // Free grid: `members` = the part-of-day title + one column per member, `shared` = "Anyone / Bonus".
  let {
    onparent,
    onadmin,
    part = 'members',
  }: { onparent: (p: { kind: 'approvals' } | { kind: 'redeem'; member: BoardMember }) => void; onadmin: () => void; part?: string } = $props();

  const b = $derived(fam.board);
  // Points history sheet: member id, the sheet reads the live member from the board.
  let historyOf = $state<number | null>(null);
  const historyMember = $derived(historyOf === null ? null : (b?.members.find((m) => m.id === historyOf) ?? null));

  // Parts of the day: the current part, "anytime" and earlier parts stay open (folding a part the moment its last
  // chore is ticked is jarring); later parts fold into one row ("Evening · 2 more") that opens on tap. Edit mode
  // opens everything.
  let unfolded = $state<string[]>([]);
  const partIdx = (p: Part): number => PART_ORDER.indexOf(p);
  function isOpen(memberId: number, g: { part: Part; chores: BoardChore[] }): boolean {
    if (app.editing || !b || g.part === 'anytime' || g.part === b.part) return true;
    if (unfolded.includes(`${memberId}:${g.part}`)) return true;
    return partIdx(g.part) < partIdx(b.part);
  }
  const left = (memberId: number, list: BoardChore[]): number =>
    list.filter((c) => c.slots.some((s) => s.member_id === memberId && s.status === 'todo')).length;
  function fold(memberId: number, p: Part): void {
    const k = `${memberId}:${p}`;
    unfolded = unfolded.includes(k) ? unfolded.filter((x) => x !== k) : [...unfolded, k];
  }
  // Local order while dragging (edit mode); null = the server's order.
  let order = $state<number[] | null>(null);
  const cols = $derived(ordered(b ? columnsFor(b) : [], order));
  const nameLen = $derived(Math.max(0, ...cols.map((m) => [...m.name].length)));
  async function saveOrder(ids: number[]): Promise<void> {
    try {
      await api('/admin/members-order', { method: 'PUT', body: { ids } });
      await loadFamily();
    } catch {
      /* the board reloads below with the last saved order */
    } finally {
      order = null;
    }
  }
  // Chores are reordered inside one part of the day (or the bonus group); chores-order wants every chore id.
  let choreOrder = $state<number[] | null>(null);
  const chores = $derived(b ? ordered(b.chores, choreOrder) : []);
  const liveChores = (ids: number[]): void => {
    choreOrder = reorderSubset(chores.map((c) => c.id), ids);
  };
  async function saveChores(ids: number[]): Promise<void> {
    try {
      const all = (await api<{ chores: Array<{ id: number }> }>('/admin/family')).chores.map((c) => c.id);
      await api('/admin/chores-order', { method: 'PUT', body: { ids: reorderSubset(all, ids) } });
      await loadFamily();
    } catch {
      /* the board reloads with the last saved order */
    } finally {
      choreOrder = null;
    }
  }
  const shared = $derived(chores.filter((c) => c.assign_mode === 'any_of'));

  function groups(memberId: number): Array<{ part: Part; chores: BoardChore[] }> {
    if (!b) return [];
    const mine = chores.filter((c) => c.assign_mode !== 'any_of' && c.slots.some((s) => s.member_id === memberId));
    return PART_ORDER.map((part) => ({ part, chores: mine.filter((c) => c.part_of_day === part) })).filter((g) => g.chores.length > 0);
  }
  const member = (id: number): BoardMember | undefined => b?.members.find((m) => m.id === id);
  // Block title (edit mode pencil): the family's name for "Anyone / Bonus", or hidden.
  const sharedTitle = $derived(titleOf('family.shared'));
</script>

{#if fam.loaded && (!b || b.members.length === 0)}
  <section class="empty">
    <h1>{t('family.emptyTitle')}</h1>
    <p>{t('family.emptyBody')}</p>
    <button type="button" class="fh-btn primary" onclick={onadmin}>{t('admin.open')}</button>
  </section>
{:else if b && part === 'members'}
  <div class="board">
    <header class="top">
      <h1>{t(`family.part.${b.part}`)}</h1>
      {#if b.pending > 0}
        <button type="button" class="approvals" onclick={() => onparent({ kind: 'approvals' })}>
          <span class="ci"><P d={mdiTimerSandEmpty} size="1.2em" /></span> {t('family.pendingCount', { n: b.pending })}
        </button>
      {/if}
    </header>
    <div
      class="cols"
      style:--n={cols.length}
      use:sortable={{ enabled: app.editing, ids: cols.map((m) => m.id), onchange: (ids) => (order = ids), ondrop: saveOrder }}
    >
      {#each cols as m (m.id)}
        <section class="col" style:--mc="var(--m-{m.color})" data-sort-id={m.id}>
          <!-- The column grip sits on the card's bottom edge (centered): nothing moves when edit mode starts. -->
          <div class="cardwrap">
            <MemberCard {m} nameLen={nameLen} onhistory={(x) => (historyOf = x.id)} />
            {#if app.editing}<button type="button" class="sort-handle colhandle" data-sort-handle aria-label={t('edit.drag', { name: m.name })}>⠿</button>{/if}
          </div>
          <div class="list">
            {#each groups(m.id) as g (g.part)}
              {@const open = isOpen(m.id, g)}
              {@const n = left(m.id, g.chores)}
              {#if app.editing || g.part === b.part || g.part === 'anytime'}
                <h3 class:now={g.part === b.part}>{t(`family.part.${g.part}`)}</h3>
              {:else}
                <button type="button" class="fold" class:shut={!open} aria-expanded={open} onclick={() => fold(m.id, g.part)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={open ? mdiChevronDown : mdiChevronRight} fill="currentColor" /></svg>
                  <span>{t(`family.part.${g.part}`)}</span>
                  {#if !open}<span class="cnt">{n > 0 ? t('family.foldLeft', { n }) : '✓'}</span>{/if}
                </button>
              {/if}
              {#if open}
              <div class="grp" use:sortable={{ enabled: app.editing, ids: g.chores.map((c) => c.id), onchange: liveChores, ondrop: saveChores }}>
                {#each g.chores as c (c.id)}
                  <div class="crow" data-sort-id={c.id}>
                    {#if app.editing}<button type="button" class="sort-handle" data-sort-handle aria-label={t('edit.drag', { name: c.title })}>⠿</button>{/if}
                    <ChoreButton chore={c} memberId={m.id} simple={m.ui === 'simple'} onpending={() => onparent({ kind: 'approvals' })} />
                  </div>
                {/each}
              </div>
              {/if}
            {:else}
              <EmptyState text={t('family.nothingToday')} icon="mdi:check-circle-outline" compact />
            {/each}
          </div>
        </section>
      {/each}
    </div>
    {#if fam.error}
      <p class="toast" role="status">{t(fam.error)}</p>
    {:else if fam.lastTick}
      <!-- Undo right after a tick: 5 s, one tap; the two-tap undo on the chore itself still works. -->
      <div class="toast undo" role="status">
        <span>{t('family.ticked', { chore: fam.lastTick.chore.title })}</span>
        <button type="button" onclick={undoLastTick}>{t('family.undo')}</button>
      </div>
    {/if}
    {#if historyMember}
      <HistorySheet m={historyMember} onclose={() => (historyOf = null)} onredeem={(x) => { historyOf = null; onparent({ kind: 'redeem', member: x }); }} />
    {/if}
  </div>
{:else if b && part === 'shared' && shared.length}
<section class="col shared">
  {#if sharedTitle.show || titleEditable()}
    <header class="sharedhead"><h2 class="block-title" class:name-off={!sharedTitle.show}>{sharedTitle.text}</h2>{#if titleEditable()}<TitleButton id="family.shared" />{/if}</header>
  {/if}
  <div class="list" use:sortable={{ enabled: app.editing, ids: shared.map((c) => c.id), onchange: liveChores, ondrop: saveChores }}>
    {#each shared as c (c.id)}
      <div class="anyof" class:taken={c.taken_by !== null} data-sort-id={c.id}>
        {#if app.editing}<button type="button" class="sort-handle anyhandle" data-sort-handle aria-label={t('edit.drag', { name: c.title })}>⠿</button>{/if}
        <div class="what"><span class="icon" aria-hidden="true">{c.icon}</span><span class="title">{c.title}</span><span class="pts">+{c.points}</span></div>
        <div class="who">
          {#if c.taken_by !== null}
            {@const m = member(c.taken_by)}
            <div class="taker" style:--mc="var(--m-{m?.color ?? 'c8'})">
              <ChoreButton chore={c} memberId={c.taken_by} onpending={() => onparent({ kind: 'approvals' })} />
              <span class="by">{m?.avatar} {m?.name}</span>
            </div>
          {:else}
            <span class="ask">{t('family.whoDid')}</span>
            {#each c.slots as s (s.member_id)}
              {@const m = member(s.member_id)}
              {#if m}
                <button type="button" class="claim" style:--mc="var(--m-{m.color})" onclick={() => tick(c, m.id)}
                  aria-label={t('family.claim', { name: m.name, chore: c.title })}><span class="face">{m.avatar}</span><span class="cname">{m.name}</span></button>
              {/if}
            {/each}
          {/if}
        </div>
      </div>
    {/each}
  </div>
</section>
{:else if b && part === 'shared'}
  <!-- Placed by hand but no "anyone" chores today: its title (and pencil) plus a short hint. -->
  <section class="col shared">
    {#if sharedTitle.show || titleEditable()}
      <header class="sharedhead"><h2 class="block-title" class:name-off={!sharedTitle.show}>{sharedTitle.text}</h2>{#if titleEditable()}<TitleButton id="family.shared" />{/if}</header>
    {/if}
    <EmptyState text={t('family.sharedNone')} icon="mdi:check-circle-outline" compact />
  </section>
{/if}

<style>
  .board {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
    min-height: 0;
  }
  .top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
  }
  h1 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-2xl);
    line-height: 1;
  }
  .approvals {
    flex: none;
    white-space: nowrap;
    min-height: var(--tap);
    padding: 0 1.4rem;
    border: 0.15rem dashed var(--pending);
    border-radius: var(--r-md);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-size: var(--fs-sm);
    font-weight: 700;
  }
  .grp {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  /* The chore keeps its full width in edit mode; the handle sits over its right end (the points). */
  .crow {
    position: relative;
    display: grid;
    min-width: 0;
  }
  .crow > .sort-handle {
    position: absolute;
    z-index: 1;
    top: 0;
    bottom: 0;
    right: 0.3rem;
    margin: auto 0;
    background: var(--paper);
  }
  .col.shared {
    height: 100%;
  }
  .anyhandle {
    position: absolute;
    right: 0.5rem;
    bottom: 0.5rem;
  }
  .cardwrap {
    position: relative;
  }
  .colhandle {
    position: absolute;
    z-index: 2;
    left: 0;
    right: 0;
    bottom: -1.4rem;
    margin: 0 auto;
  }
  .cols {
    flex: 1;
    min-height: 0;
    display: grid;
    /* A narrow block (e.g. added on another page) swipes sideways instead of cutting names. */
    grid-template-columns: repeat(var(--n), minmax(15rem, 1fr));
    gap: 1.2rem;
    overflow-x: auto;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    min-height: 0;
    min-width: 0;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    padding: 0.1rem;
  }
  h3 {
    margin: 0.5rem 0 0.1rem;
    font-size: var(--fs-xs);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }
  .fold {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: var(--tap);
    margin: 0.3rem 0 0;
    padding: 0 0.4rem 0 0;
    border: 0;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--fs-xs);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    text-align: left;
  }
  .fold svg {
    width: 1.5rem;
    height: 1.5rem;
  }
  .fold.shut {
    min-height: var(--tap-md);
    padding: 0 1rem 0 0.6rem;
    border: 0.12rem dashed var(--rule);
    border-radius: var(--r-md);
  }
  .cnt {
    margin-left: auto;
    letter-spacing: 0;
    text-transform: none;
    color: var(--ink);
  }
  .toast.undo {
    display: flex;
    align-items: center;
    gap: 1.4rem;
    padding: 0.5rem 0.6rem 0.5rem 1.8rem;
  }
  .toast.undo button {
    min-height: var(--tap);
    padding: 0 1.4rem;
    border: 0;
    border-radius: var(--r-md);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-weight: 700;
  }
  h3.now {
    color: var(--ink);
  }
  h3.now::after {
    content: '';
    display: inline-block;
    width: 0.6rem;
    height: 0.6rem;
    margin-left: 0.5rem;
    border-radius: 50%;
    background: var(--mc, var(--ink));
    vertical-align: middle;
  }
  /* Same heading as the part of the day next to it. */
  .sharedhead {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-height: var(--tap);
  }
  .anyof {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.7rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-md);
    background: var(--paper);
  }
  .anyof.taken {
    border: 0;
    padding: 0;
    background: transparent;
  }
  .anyof.taken .what {
    display: none;
  }
  .what {
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
  }
  .what .icon {
    font-size: var(--fs-lg);
  }
  .what .title {
    font-weight: 600;
    font-size: var(--fs-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .what .pts {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-md);
    color: var(--ink-soft);
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .ask {
    width: 100%;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
  }
  .claim {
    min-width: var(--tap);
    max-width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 0;
    border: 0;
    background: transparent;
    line-height: 1.1;
  }
  .face {
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    border: 0.2rem solid var(--mc);
    border-radius: 50%;
    background: color-mix(in srgb, var(--mc) 18%, var(--paper));
    font-size: var(--fs-lg);
    line-height: 1;
  }
  .cname {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--fs-xs);
  }
  .taker {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .by {
    padding-left: 0.6rem;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
  }
  .empty {
    max-width: 44rem;
    margin: 2rem auto 0;
    text-align: center;
  }
  .empty h1 {
    margin-bottom: 1rem;
  }
  .empty p {
    font-size: var(--fs-md);
    color: var(--ink-soft);
  }
  /* Centered with margin auto, never translate(-50%): half-pixel text is blurry. */
  .toast {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 2rem;
    z-index: var(--z-toast);
    width: fit-content;
    margin: 0 auto;
    padding: 1rem 1.8rem;
    border-radius: var(--r-md);
    background: var(--ink);
    color: var(--paper);
    font-weight: 600;
    font-size: var(--fs-sm);
  }
  /* Phones (< 768 px, Ingress): one column, the page scrolls (App.svelte). */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    /* The bonus list ends the column (bottom of the page): the undo toast goes to the top there. */
    .toast {
      top: 1rem;
      bottom: auto;
    }
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
