<script lang="ts">
  // Points history of one member (tap on the progress bar or the points). Read-only for everyone at the wall;
  // redeeming a reached reward still goes through the parent PIN (ParentSheet).
  // COMPLIANCE: shows only what the board already shows (first name, chore / reward titles, amounts, times).
  import { loadHistory, type BoardMember, type HistoryItem, type MemberHistory } from '../lib/family.svelte';
  import { formatTime, relativeDay, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { m, onclose, onredeem }: { m: BoardMember; onclose: () => void; onredeem: (m: BoardMember) => void } = $props();
  let h = $state<MemberHistory | null>(null);
  let failed = $state(false);

  $effect(() => {
    const id = m.id;
    void m.balance; // reload when the points change (a tick from another screen)
    loadHistory(id).then((r) => (h = r)).catch(() => (failed = true));
  });

  // Group by local day of the family (the server stores UTC ISO times).
  const dayKey = (iso: string): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: app.settings.time_zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); // machine key, never shown
  const today = $derived(dayKey(new Date().toISOString()));
  const days = $derived.by(() => {
    const out: Array<{ day: string; items: HistoryItem[]; sum: number }> = [];
    for (const i of h?.items ?? []) {
      const d = dayKey(i.at);
      let g = out.at(-1);
      if (!g || g.day !== d) out.push((g = { day: d, items: [], sum: 0 }));
      g.items.push(i);
      g.sum += i.amount;
    }
    return out;
  });

  function what(i: HistoryItem): string {
    if (i.ref === 'streak') return t(i.amount >= 0 ? 'history.streak' : 'history.streakBack');
    if (i.kind === 'redeem') return t('history.redeemed', { title: i.title ?? '?' });
    if (i.kind === 'adjust') return t('history.undone', { title: i.title ?? '?' });
    return i.title ?? t('history.gone');
  }
  const icon = (i: HistoryItem): string => (i.ref === 'streak' ? '🔥' : i.icon ?? '•');
</script>

<SheetFrame label={t('history.title', { name: m.name })} {onclose} editOnly={false}>
  <h2>{t('history.title', { name: m.name })}</h2>
  {#if failed}
    <p class="fh-err" role="alert">{t('history.error')}</p>
  {:else if !h}
    <p class="fh-note">…</p>
  {:else}
    <div class="sum">
      <div><span class="big">{h.balance}</span><span class="lbl">{t('history.balance')}</span></div>
      <div><span class="big">{h.week_total >= 0 ? '+' : ''}{h.week_total}</span><span class="lbl">{t('history.week')}</span></div>
      {#if m.streak > 0}<div><span class="big">🔥 {m.streak}</span><span class="lbl">{t('history.streakDays')}</span></div>{/if}
    </div>

    {#if h.rewards.length}
      <h3 class="fh-label">{t('history.rewards')}</h3>
      <ul class="rewards">
        {#each h.rewards as r (r.id)}
          {@const pct = Math.min(100, Math.round((h.balance / r.cost) * 100))}
          <li style:--mc="var(--m-{m.color})">
            <span class="ricon" aria-hidden="true">{r.icon}</span>
            <span class="rmain">
              <span class="rtitle">{r.title}</span>
              <span class="bar"><span style:width="{pct}%"></span></span>
              <small>{h.balance >= r.cost ? t('history.ready') : t('history.toGo', { n: r.cost - h.balance })}</small>
            </span>
            {#if h.balance >= r.cost}
              <button type="button" class="fh-btn primary" onclick={() => onredeem({ ...m, goal: { id: r.id, title: r.title, icon: r.icon, cost: r.cost, reached: true } })}>
                {t('history.use')}
              </button>
            {:else}
              <span class="rnum">{h.balance}/{r.cost}</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <h3 class="fh-label">{t('history.recent')}</h3>
    {#each days as g (g.day)}
      <div class="dayhead"><span>{relativeDay(g.day, today)}</span><span>{g.sum >= 0 ? '+' : ''}{g.sum}</span></div>
      <ul class="rows">
        {#each g.items as i (i.id)}
          <li>
            <span class="i" aria-hidden="true">{icon(i)}</span>
            <span class="w">{what(i)}</span>
            <span class="tm">{formatTime(i.at)}</span>
            <strong class:neg={i.amount < 0}>{i.amount > 0 ? '+' : ''}{i.amount}</strong>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="fh-note">{t('history.empty')}</p>
    {/each}
  {/if}
</SheetFrame>

<style>
  .sum {
    display: flex;
    gap: 2.4rem;
    margin: 0.4rem 0 0.6rem;
  }
  .sum div {
    display: flex;
    flex-direction: column;
  }
  .big {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-xl);
    line-height: 1;
  }
  .lbl {
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .rewards {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .rewards li {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-height: var(--tap-md);
    padding: 0.5rem 0.8rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
  }
  .ricon {
    font-size: var(--fs-lg);
  }
  .rmain {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .rtitle {
    font-weight: 600;
  }
  .rmain small {
    color: var(--ink-soft);
  }
  .bar {
    height: 0.6rem;
    border-radius: 0.3rem;
    background: color-mix(in srgb, var(--ink) 12%, transparent);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--mc);
  }
  .rnum {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-md);
  }
  .dayhead {
    display: flex;
    justify-content: space-between;
    margin: 1rem 0 0.3rem;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .rows li {
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr) auto 3.6rem;
    align-items: center;
    gap: 0.6rem;
    min-height: var(--tap);
    border-bottom: 0.1rem solid var(--rule);
  }
  .i {
    font-size: var(--fs-md);
    text-align: center;
  }
  .w {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tm {
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  .rows strong {
    text-align: right;
    font-family: var(--font-display);
    font-size: var(--fs-md);
  }
  .rows strong.neg {
    color: var(--ink-soft);
  }
</style>
