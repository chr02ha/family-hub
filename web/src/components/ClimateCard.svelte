<script lang="ts">
  import { control, dash, displayName, type DashBinding } from '../lib/dashboard.svelte';
  import { t, formatNumber } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';

  let { binding }: { binding: DashBinding } = $props();

  const e = $derived(dash.entities[binding.entity_id]);
  const unavailable = $derived(!e || e.state === 'unavailable');
  let pending = $state<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const step = $derived(e?.step && e.step > 0 ? e.step : 0.5);
  const target = $derived(pending ?? e?.target_temp ?? null);
  const fmt = (v: number | null | undefined): string =>
    v === null || v === undefined ? '–' : (Math.round(v * 10) / 10).toString().replace('.', decimal());
  const action = $derived.by(() => {
    const key = e?.hvac_action ? `climate.${e.hvac_action}` : e?.state === 'off' ? 'climate.off' : '';
    const label = key ? t(key) : '';
    return label === key ? '' : label; // unknown HA action: show nothing rather than a raw key
  });

  const decimal = (): string => formatNumber(1.5).charAt(1);

  function bump(dir: 1 | -1): void {
    if (target === null || !e) return;
    const min = e.min_temp ?? 5;
    const max = e.max_temp ?? 35;
    const next = Math.round((target + dir * step) / step) * step;
    pending = Math.round(Math.min(max, Math.max(min, next)) * 10) / 10;
    clearTimeout(timer);
    timer = setTimeout(send, 700); // wait for the last tap, then send once
  }

  // Quick temperatures: one tap sends that target at once (clamped to what the thermostat accepts).
  function preset(v: number): void {
    if (!e) return;
    clearTimeout(timer);
    pending = Math.min(e.max_temp ?? 35, Math.max(e.min_temp ?? 5, v));
    void send();
  }

  async function send(): Promise<void> {
    const v = pending;
    if (v === null) return;
    await control('climate.set_temperature', binding.entity_id, { temperature: v }, (x) => {
      x.target_temp = v;
    });
    pending = null;
  }
</script>

<section class="card" class:na={unavailable} aria-label={displayName(binding)}>
  {#if binding.show_name !== false || app.editing}<h2 class:name-off={binding.show_name === false}>{displayName(binding)}</h2>{/if}
  <div class="row">
    <button type="button" onclick={() => bump(-1)} disabled={unavailable} aria-label={t('climate.less')}>−</button>
    <div class="value">
      <span class="num">{fmt(target)}°</span>
      <span class="cur">{t('climate.current', { temp: fmt(e?.current_temp) })}</span>
    </div>
    <button type="button" onclick={() => bump(1)} disabled={unavailable} aria-label={t('climate.more')}>+</button>
  </div>
  {#if action}<p class="action">{action}</p>{/if}
  {#if binding.presets?.length}
    <div class="presets">
      {#each binding.presets as v (v)}
        <button type="button" class:on={target === v} aria-pressed={target === v} disabled={unavailable} onclick={() => preset(v)}
          aria-label={t('climate.preset', { t: fmt(v) })}>{fmt(v)}°</button>
      {/each}
    </div>
  {/if}
</section>

<style>
  /* Fills its cell of the widget's grid: the digits follow the cell; a low cell drops the presets and
     the action, a very low or narrow one also the title (the aria-label keeps the name) and gets smaller +/-. */
  .card {
    position: relative;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: clamp(0.8rem, 5cqmin, 1.6rem) clamp(0.9rem, 5cqmin, 1.8rem);
    border-radius: var(--r-md);
    background: var(--paper);
    border: 0.12rem solid var(--rule);
  }
  .card.na {
    border-style: dashed;
    border-color: var(--ink-soft);
    color: var(--ink-soft);
  }
  .card.na h2 {
    color: var(--ink-soft);
  }
  /* One card-title style on every tile: --fs-md, bold, ink. h2: no jump from the page h1. */
  h2 {
    margin: 0 0 0.8rem;
    font-size: var(--fs-md);
    font-weight: 700;
    color: var(--ink);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .value {
    min-width: 0;
    text-align: center;
  }
  .num {
    display: block;
    font-family: var(--font-display);
    font-weight: 700;
    font-size: clamp(3.2rem, min(26cqh, 18cqw), 8rem); /* "22,5°" must fit between the buttons */
    line-height: 0.9;
    white-space: nowrap;
  }
  .cur {
    font-size: var(--fs-xs);
    color: var(--ink-soft);
  }
  /* flex: none keeps them round: a wide value ("22,5°") would squeeze them into ovals. */
  button {
    flex: none;
    width: 5.8rem;
    height: 5.8rem;
    border: 0.14rem solid var(--ink);
    border-radius: 50%;
    background: transparent;
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-2xl);
    line-height: 1;
  }
  button:active {
    background: var(--ink);
    color: var(--paper);
  }
  .action {
    margin: 0.8rem 0 0;
    text-align: center;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-md);
  }
  .presets {
    display: flex;
    justify-content: center;
    gap: 0.6rem;
    margin-top: 0.8rem;
  }
  .presets button {
    min-width: 5.2rem;
    min-height: var(--tap);
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-md);
    background: transparent;
    color: var(--ink);
    font-family: var(--font-display);
    font-size: var(--fs-md);
    font-weight: 700;
  }
  @container (max-height: 15rem) {
    .presets,
    .action {
      display: none;
    }
  }
  @container (max-height: 10rem) or (max-width: 19rem) {
    h2 {
      display: none;
    }
    .row > button {
      width: var(--tap);
      height: var(--tap);
      font-size: var(--fs-xl);
    }
    .cur {
      display: none;
    }
  }
  /* Very narrow: the buttons keep their size, the digits give way, so "+" never lies over the value. */
  @container (max-width: 13rem) {
    .card {
      padding-inline: 0.5rem;
    }
    .row {
      gap: 0.3rem;
    }
    .num {
      font-size: 2.4rem;
    }
  }
  .presets button.on {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--paper);
  }
</style>
