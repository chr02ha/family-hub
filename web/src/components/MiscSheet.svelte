<script lang="ts">
  // Air purifier / fan (power, speed, preset) and garden valve (open for a few minutes, close).
  // A valve opens for a fixed time and the backend closes it again (POST /api/valve), unless Family Hub restarts first.
  import { mdiPower, mdiWater, mdiWaterOff } from '@mdi/js';
  import { control, dash } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { valveRunning, valveText } from '../lib/entity-text';
  import { can, fanPercent, fanPreset, valve } from '../lib/media';
  import P from './P.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { entityId, onclose }: { entityId: string; onclose: () => void } = $props();
  const e = $derived(dash.entities[entityId]);
  const on = $derived(e?.state === 'on');
  const open = $derived(valveRunning(e));
  const na = $derived(!e || e.state === 'unavailable' || e.state === 'unknown');
  const MINUTES = [5, 10, 15, 30];
</script>

<SheetFrame label={e?.name ?? entityId} {onclose} editOnly={false}>
  <h2>{e?.name ?? entityId}</h2>
  {#if e?.kind === 'fan'}
    <div class="fh-row">
      <button type="button" class="fh-btn big" class:on aria-pressed={on} onclick={() => control(`fan.${on ? 'turn_off' : 'turn_on'}`, entityId, {}, (v) => (v.state = on ? 'off' : 'on'))}>
        <P d={mdiPower} size="1.8rem" /> {on ? t('media.turnOff') : t('media.turnOn')}
      </button>
    </div>
    {#if can(e, 'speed') && e.percentage != null}
      <p class="fh-label">{t('fan.speed')}</p>
      <div class="vol">
        <input type="range" min="0" max="100" step="1" value={e.percentage} aria-label={t('fan.speed')} data-noswipe
          oninput={(ev) => fanPercent(entityId, Number((ev.currentTarget as HTMLInputElement).value))} />
        <output>{e.percentage}%</output>
      </div>
    {/if}
    {#if can(e, 'preset') && e.presets?.length}
      <p class="fh-label">{t('fan.mode')}</p>
      <div class="fh-picks picks">
        {#each e.presets as p (p)}
          <button type="button" class="fh-btn" class:on={e.preset === p} aria-pressed={e.preset === p} onclick={() => fanPreset(entityId, p)}>{p}</button>
        {/each}
      </div>
    {/if}
  {:else if e?.kind === 'valve'}
    <p class="st"><b>{valveText(e)}</b></p>
    <p class="fh-label">{t('valve.water')}</p>
    <div class="fh-picks picks">
      {#each MINUTES as m (m)}
        <button type="button" class="fh-btn big" disabled={na} onclick={() => valve(entityId, m)}><P d={mdiWater} size="1.8rem" /> {t('valve.minutes', { n: m })}</button>
      {/each}
    </div>
    {#if open}
      <div class="fh-row"><button type="button" class="fh-btn big primary" onclick={() => valve(entityId, 0)}><P d={mdiWaterOff} size="1.8rem" /> {t('valve.close')}</button></div>
    {/if}
    <p class="fh-note">{t('valve.hint')}</p>
  {/if}
</SheetFrame>

<style>
  .big {
    min-height: 5.2rem;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    font-size: var(--fs-md);
  }
  .picks {
    justify-content: flex-start;
  }
  .st {
    font-size: var(--fs-md);
    margin: 0 0 1rem;
  }
  .vol {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .vol input {
    flex: 1;
    height: var(--tap-md);
    accent-color: var(--ink);
  }
  .vol output {
    min-width: 4rem;
    font-family: var(--font-display);
    font-size: var(--fs-lg);
    font-weight: 700;
  }
</style>
