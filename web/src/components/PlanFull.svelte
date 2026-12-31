<script lang="ts">
  // One floor plan on the whole screen. Devices work as on the block (tap = toggle / sheet); arrows or a
  // swipe go to the other levels; a swipe up or down (or the button) shows the devices by room; ✕, Escape, edit mode or 2 idle minutes close it (the wall must not stay stuck here).
  import { dialog } from '../lib/dialog';
  import { untrack } from 'svelte';
  import { mdiChevronLeft, mdiChevronRight, mdiClose } from '@mdi/js';
  import { dash, type Plan } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { portal } from '../lib/portal';
  import { app } from '../lib/store.svelte';
  import { swipe } from '../lib/swipe';
  import { titleOf } from '../lib/titles.svelte';
  import PlanRoomsBoard from './PlanRoomsBoard.svelte';
  import PlanView from './PlanView.svelte';

  let { planId, onclose, onmore, ondim }: {
    planId: number; onclose: () => void; onmore: (entityId: string) => void; ondim: (entityId: string) => void;
  } = $props();
  // The level shown; starts at the tapped plan (snapshot: arrows / swipe change it here, not in the parent).
  let current = $state(untrack(() => planId));
  const plans = $derived(dash.plans);
  const idx = $derived(plans.findIndex((p) => p.id === current));
  const plan = $derived<Plan | undefined>(plans[idx]);
  const nameOf = (p: Plan): string => titleOf(`plan:${p.id}`).name ?? p.name;

  function go(dir: -1 | 1): void {
    const next = plans[idx + dir];
    if (next) show(next.id);
  }
  // Devices by room instead of the plan; every level opens on its plan.
  let rooms = $state(false);
  const canFlip = $derived(app.settings.plan_rooms_enabled && !!plan && plan.items.some((i) => i.tap !== 'none'));
  function show(id: number): void {
    current = id;
    rooms = false;
  }
  let flippedAt = 0;
  function flip(): boolean {
    if (!canFlip || Date.now() - flippedAt < 320) return false;
    flippedAt = Date.now();
    rooms = !rooms;
    return true;
  }

  const IDLE_MS = 120_000;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const poke = (): void => {
    clearTimeout(idle);
    idle = setTimeout(onclose, IDLE_MS);
  };
  $effect(() => {
    poke();
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onclose();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(idle);
      window.removeEventListener('keydown', key);
    };
  });
  $effect(() => {
    if (app.editing || !plan) onclose();
  });
</script>

{#if plan}
  <div use:portal>
    <div class="planfull" class:rooms={rooms && canFlip} role="dialog" aria-modal="true" use:dialog aria-label={nameOf(plan)} tabindex="-1"
      onpointerdown={poke} use:swipe={{ enabled: plans.length > 1 || canFlip, onswipe: (d) => go(d), onvertical: canFlip ? flip : undefined }}>
      <header>
        <h2>{nameOf(plan)}</h2>
        {#if plans.length > 1}
          <div class="levels">
            {#each plans as p (p.id)}
              <button type="button" class="lvl" class:on={p.id === current} aria-pressed={p.id === current} onclick={() => show(p.id)}>{nameOf(p)}</button>
            {/each}
          </div>
        {/if}
        <button type="button" class="round" onclick={onclose} aria-label={t('admin.close')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiClose} fill="currentColor" /></svg>
        </button>
      </header>
      <div class="body">
        {#if idx > 0 && !(rooms && canFlip)}
          <button type="button" class="round nav prev" onclick={() => go(-1)} aria-label={t('plans.prev')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiChevronLeft} fill="currentColor" /></svg>
          </button>
        {/if}
        {#if rooms && canFlip}
          <div class="roomsbox" data-rooms-scroll><PlanRoomsBoard {plan} {ondim} {onmore} onflip={flip} /></div>
        {:else}
          {#key plan.id}<PlanView {plan} full {onmore} onitem={() => {}} onflip={canFlip ? flip : undefined} />{/key}
        {/if}
        {#if idx < plans.length - 1 && !(rooms && canFlip)}
          <button type="button" class="round nav next" onclick={() => go(1)} aria-label={t('plans.next')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiChevronRight} fill="currentColor" /></svg>
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  /* Under the device sheets it opens (dimmer, thermostat), above the grid. */
  .planfull[role='dialog'] {
    position: fixed;
    inset: 0;
    z-index: calc(var(--z-sheet) - 1);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 1rem;
    padding: 1.6rem 2rem 2rem;
    background: var(--wall);
    color: var(--ink);
    /* The swipes are ours: the page behind must not take the gesture. */
    touch-action: pinch-zoom;
  }
  .planfull.rooms[role='dialog'] {
    touch-action: pan-y pinch-zoom;
  }
  .roomsbox {
    height: 100%;
    min-height: 0;
    overflow-y: auto;
  }
  header {
    display: flex;
    align-items: center;
    gap: 1.4rem;
  }
  h2 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl);
    line-height: 1.2;
  }
  .levels {
    display: flex;
    gap: 0.5rem;
    margin-left: auto;
  }
  .lvl {
    min-height: var(--tap-md);
    padding: 0 1.6rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-lg);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-weight: 600;
  }
  .lvl.on {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--paper);
  }
  .round {
    flex: none;
    width: var(--tap-lg);
    height: var(--tap-lg);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
    box-shadow: var(--shadow-sm);
  }
  header .round {
    margin-left: auto;
  }
  .levels + .round {
    margin-left: 0;
  }
  .round svg {
    width: 2rem;
    height: 2rem;
  }
  .body {
    position: relative;
    min-height: 0;
  }
  .nav {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 3;
    margin: auto 0;
  }
  .prev {
    left: 0;
  }
  .next {
    right: 0;
  }
</style>
