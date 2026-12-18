<script lang="ts">
  import EmptyState from './EmptyState.svelte';
  // Home extras: energy flow and car. Read-only views of entities chosen in the widget's
  // pencil; nothing here calls Home Assistant.
  import { dash, type EntityView } from '../lib/dashboard.svelte';
  import { entityText } from '../lib/entity-text';
  import { formatNumber, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import MdiIcon from './MdiIcon.svelte';
  import TitleButton from './TitleButton.svelte';
  import { longpress } from '../lib/longpress';
  import { hasHistory, holdFor, openHistory } from '../lib/moreinfo.svelte';
  import { titleEditable, titleOf } from '../lib/titles.svelte';

  let { part }: { part: string } = $props();
  const tt = $derived(titleOf(`home.${part}`));
  const empty = $derived(!Object.values((part === 'energy' ? app.settings.energy : app.settings.car) ?? {}).some(Boolean));

  const ent = (id: string | null | undefined): EntityView | undefined => (id ? dash.entities[id] : undefined);
  const ok = (e: EntityView | undefined): e is EntityView => !!e && e.state !== 'unavailable' && e.state !== 'unknown' && e.state.trim() !== '';
  const num = (e: EntityView | undefined): number | null => (ok(e) && Number.isFinite(Number(e.state)) ? Number(e.state) : null);
  /** Power in W whatever the sensor's unit (W / kW). */
  const watts = (e: EntityView | undefined): number | null => {
    const v = num(e);
    return v === null ? null : e?.unit === 'kW' ? v * 1000 : v;
  };
  const power = (w: number | null): string => (w === null ? '–' : Math.abs(w) >= 1000 ? `${formatNumber(w / 1000)} kW` : `${formatNumber(Math.round(w), 0)} W`);

  // ---- energy
  const en = $derived(app.settings.energy);
  const solar = $derived(watts(ent(en.solar)));
  const load = $derived(watts(ent(en.load)));
  const grid = $derived(watts(ent(en.grid)));
  const soc = $derived(num(ent(en.battery_soc)));
  const bat = $derived(watts(ent(en.battery_power)));
  const surplus = $derived(solar !== null && load !== null ? solar - load : null);
  // A simple rule the family can act on: more than 1.5 kW spare from the panels = run the washer / dishwasher now.
  const advice = $derived(surplus !== null && surplus >= 1500 ? 'energy.advice.surplus' : grid !== null && grid > 2500 ? 'energy.advice.heavy' : null);
  const kwh = (id: string | null): string | null => {
    const v = num(ent(id));
    return v === null ? null : `${formatNumber(v)} kWh`;
  };

  // ---- car
  const car = $derived(app.settings.car);
  const lockE = $derived(ent(car.locked));
  // binary_sensor with device class lock: on = unlocked (HA convention); a sensor reports its own words.
  const locked = $derived(!ok(lockE) ? null : lockE.kind === 'binary_sensor' ? lockE.state === 'off' : /^(locked|closed|blocat)/i.test(lockE.state));

  // Every value is a button, so a long press opens its history instead of the page's full-screen hold:
  // tap or long press = the history of its sensor (never long-press-only).
  const hist = (id: string | null | undefined): void => {
    if (!app.editing && id && hasHistory(id)) openHistory(id);
  };
</script>

{#snippet cell(id: string | null, icon: string, value: string, label: string, warn = false)}
  <button type="button" class="cell" class:warn onclick={() => hist(id)} use:longpress={holdFor(id)}>
    <MdiIcon {icon} size="2.2rem" /><b>{value}</b><span>{label}</span>
  </button>
{/snippet}

<section class="hx" aria-label={tt.text}>
  {#if tt.show || titleEditable()}
    <header class="ht">
      <h2 class="block-title" class:name-off={!tt.show}>{tt.text}</h2>
      {#if titleEditable()}<TitleButton id={`home.${part}`} />{/if}
    </header>
  {/if}

  {#if empty}
    <!-- Added but no sensors chosen yet: they are chosen from this widget's pencil. -->
    <EmptyState text={t('home.emptyWidget')} icon="mdi:chart-line" action />
  {:else if part === 'energy'}
    <div class="flow">
      {#if en.solar}{@render cell(en.solar, 'solar-power', power(solar), t('energy.solar'))}{/if}
      {#if en.load}{@render cell(en.load, 'home-lightning-bolt', power(load), t('energy.load'))}{/if}
      {#if en.grid}{@render cell(en.grid, 'transmission-tower', power(grid === null ? null : Math.abs(grid)), grid !== null && grid < 0 ? t('energy.export') : t('energy.import'))}{/if}
      {#if en.battery_soc || en.battery_power}
        {@render cell(en.battery_soc ?? en.battery_power, bat !== null && bat > 0 ? 'battery-charging' : 'battery', soc === null ? power(bat) : `${formatNumber(soc, 0)}%`,
          soc !== null && bat !== null ? power(Math.abs(bat)) : t('energy.battery'))}
      {/if}
    </div>
    {#if advice}<p class="advice" role="status">{t(advice)}</p>{/if}
    {#if en.forecast_today || en.forecast_tomorrow}
      <p class="fc">
        {#if kwh(en.forecast_today)}<button type="button" class="fcb" onclick={() => hist(en.forecast_today)} use:longpress={holdFor(en.forecast_today)}>{t('energy.today')}: <b>{kwh(en.forecast_today)}</b></button>{/if}
        {#if kwh(en.forecast_tomorrow)}<button type="button" class="fcb" onclick={() => hist(en.forecast_tomorrow)} use:longpress={holdFor(en.forecast_tomorrow)}>{t('energy.tomorrow')}: <b>{kwh(en.forecast_tomorrow)}</b></button>{/if}
      </p>
    {/if}
  {:else if part === 'car'}
    <div class="flow">
      {#if car.level}{@render cell(car.level, 'car-electric', entityText(ent(car.level)), t('car.level'))}{/if}
      {#if car.range}{@render cell(car.range, 'flash', entityText(ent(car.range)), t('car.range'))}{/if}
      {#if car.locked}{@render cell(car.locked, locked === false ? 'lock-open' : 'lock', locked === null ? '–' : locked ? t('car.locked') : t('car.unlocked'), t('car.doors'), locked === false)}{/if}
      {#if car.mileage}{@render cell(car.mileage, 'car-electric', entityText(ent(car.mileage)), t('car.mileage'))}{/if}
    </div>
  {/if}
</section>

<style>
  .hx {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    padding: 1.2rem 1.4rem;
    background: var(--paper);
    border-radius: var(--r-md);
    box-shadow: var(--shadow-sm);
    overflow: auto;
  }
  .ht {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .flow {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.8rem;
  }
  .cell {
    font: inherit;
    border: 0;
    cursor: pointer;
    min-height: var(--tap);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 0.8rem 0.4rem;
    border-radius: var(--r-sm);
    background: var(--wall);
    color: var(--ink);
    text-align: center;
  }
  .cell b {
    font-family: var(--font-display);
    font-size: var(--fs-xl);
    line-height: 1.1;
  }
  .cell span {
    font-size: var(--fs-sm);
    color: var(--ink-soft);
  }
  .cell.warn {
    outline: 0.3rem solid var(--danger);
  }
  .advice {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-lg);
    color: var(--ink);
  }
  .fc {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 1.6rem;
    font-size: var(--fs-md);
    color: var(--ink-soft);
  }
  .fcb {
    font: inherit;
    color: inherit;
    background: none;
    border: 0;
    padding: 0;
    min-height: var(--tap-sm);
    cursor: pointer;
  }
  .fc b {
    color: var(--ink);
  }
</style>
