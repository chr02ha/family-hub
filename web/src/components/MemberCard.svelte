<script lang="ts">
  import type { BoardMember } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';

  // nameLen: the longest name on the board, so every card's name shrinks to the same size (columns match).
  // onhistory: a tap on the points or the progress bar opens the member's points history (rewards inside;
  // redeeming there still needs the parent PIN).
  let { m, onhistory, nameLen = 0 }: { m: BoardMember; onhistory: (m: BoardMember) => void; nameLen?: number } = $props();
  const dayWord = (i: number, v: boolean | null): string =>
    `${i === 6 ? t('agenda.today') : t('history.daysAgo', { n: 6 - i })}: ${v === true ? t('history.dayDone') : v === false ? t('history.dayMissed') : t('history.dayFree')}`;
  const pct = $derived(m.goal ? Math.min(100, Math.round((m.balance / m.goal.cost) * 100)) : 0);
</script>

<header class="card">
  <span class="avatar" aria-hidden="true">{m.avatar}</span>
  <div class="who">
    <h2 style:--len={Math.max([...m.name].length, nameLen, 4)}>{m.name}</h2>
  </div>
  <p class="meta">
    {#if m.streak > 0}<span class="streak" title={t('family.streak', { days: m.streak })}>🔥 {m.streak}</span>{/if}
    {#if m.left_today > 0}<span>{t('family.left', { n: m.left_today })}</span>{:else}<span class="alldone">{t('family.allDone')}</span>{/if}
    <!-- Last 7 days (today last): filled = all done, ring = missed, faint = nothing expected; words in the labels. -->
    <span class="week" role="img" aria-label={(m.week ?? []).map((v, i) => dayWord(i, v)).join('; ')}>
      {#each m.week ?? [] as v, i (i)}<i class:on={v === true} class:off={v === false}></i>{/each}
    </span>
  </p>
  <button type="button" class="points" onclick={() => onhistory(m)} aria-label={`${t('family.points', { n: m.balance })}. ${t('history.open')}`}>
    <span class="num">{m.balance}</span>
    <span class="unit">{t('family.pts')}</span>
  </button>
  {#if m.goal}
    <button type="button" class="goal" class:reached={m.goal.reached} onclick={() => onhistory(m)}
      aria-label={`${Math.min(m.balance, m.goal.cost)}/${m.goal.cost} ${m.goal.reached || m.balance >= m.goal.cost ? t('history.ready') : t('history.toGo', { n: m.goal.cost - m.balance })}. ${t('family.goalLabel', { reward: m.goal.title, have: m.balance, need: m.goal.cost })}. ${t('history.open')}`}>
      <span class="gicon" aria-hidden="true">{m.goal.icon}</span>
      <span class="bar"><span style:width="{pct}%"></span></span>
      <span class="gnum">{Math.min(m.balance, m.goal.cost)}/{m.goal.cost}</span>
      <span class="togo">{m.goal.reached || m.balance >= m.goal.cost ? t('history.ready') : t('history.toGo', { n: m.goal.cost - m.balance })}</span>
    </button>
  {/if}
</header>

<style>
  .card {
    display: grid;
    grid-template-columns: 4.4rem minmax(0, 1fr) auto;
    grid-template-areas: 'avatar who points' 'meta meta meta' 'goal goal goal';
    align-items: center;
    gap: 0.6rem 0.9rem;
    padding: 1rem 1.1rem;
    border-radius: var(--r-md);
    background: var(--hero);
    color: var(--on-hero);
    border-top: 0.5rem solid var(--mc);
  }
  .avatar {
    grid-area: avatar;
    width: var(--tap-md);
    height: var(--tap-md);
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--mc);
    font-size: var(--fs-xl);
  }
  /* .who is a container so the name can shrink to its width instead of being cut ("Mira..."). */
  .who {
    grid-area: who;
    min-width: 0;
    container-type: inline-size;
  }
  /* A narrow column: the name goes on its own row under the avatar and the points. */
  @container (max-width: 15rem) {
    .card {
      grid-template-areas: 'avatar . points' 'who who who' 'meta meta meta' 'goal goal goal';
      gap: 0.4rem 0.6rem;
      padding: 0.7rem 0.8rem;
    }
  }
  h2 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    /* ~0.62em per glyph (wide letters like M count more): shrink long names to fit, never below 1.05rem
       (reached only in narrow columns, e.g. the members block added on another page). */
    font-size: max(1.05rem, min(2.1rem, calc(100cqi / (var(--len) * 0.62))));
    line-height: 1.1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    grid-area: meta;
    margin: 0;
    display: flex;
    gap: 0.8rem;
    font-size: var(--fs-xs);
    opacity: 0.85;
  }
  /* The words in the card's ink (the member colour on the card failed 4.5:1, axe in the e2e gate); the colour stays on
     the check mark in front. */
  .alldone {
    font-weight: 700;
    white-space: nowrap;
  }
  .alldone::before {
    content: '✓ ';
    color: var(--mc);
  }
  .points {
    grid-area: points;
    min-height: var(--tap-md);
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: right;
    line-height: 0.9;
  }
  .week {
    /* In narrow columns the dots shrink, so "all done" stays on one line. */
    min-width: 0;
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }
  .week i {
    width: 0.75rem;
    min-width: 0;
    aspect-ratio: 1;
    border-radius: 50%;
    background: color-mix(in srgb, var(--on-hero) 18%, transparent);
  }
  .week i.on {
    background: var(--mc);
  }
  .week i.off {
    background: transparent;
    box-shadow: inset 0 0 0 0.12rem color-mix(in srgb, var(--on-hero) 55%, transparent);
  }
  .togo {
    grid-column: 2 / 4;
    margin-top: -0.3rem;
    font-size: var(--fs-xs);
    opacity: 0.75;
    text-align: left;
  }
  .num {
    display: block;
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-2xl);
  }
  .unit {
    font-size: var(--fs-xs);
    opacity: 0.75;
  }
  .goal {
    grid-area: goal;
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.7rem;
    min-height: var(--tap);
    padding: 0 0.6rem;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: inherit;
    font: inherit;
  }
  .goal.reached {
    background: color-mix(in srgb, var(--mc) 30%, transparent);
  }
  .gicon {
    font-size: var(--fs-lg);
  }
  .bar {
    height: 0.7rem;
    border-radius: 0.35rem;
    background: color-mix(in srgb, var(--on-hero) 20%, transparent);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--mc);
  }
  .gnum {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-md);
  }
  /* Phones: 1rem = 12.5px, the points button needs its own 44 px width. */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .points {
      min-width: var(--tap);
    }
  }
  .card :global(:focus-visible) {
    --focus: var(--on-hero);
  }
</style>
