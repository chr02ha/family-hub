<script lang="ts">
  // Tile for the device kinds that do more than on/off: media player (cover, what plays, play/pause, next),
  // robot vacuum (state, battery, start/pause, home) and camera (snapshot every 5 s; tap = full screen, live when it can).
  // COMPLIANCE: camera pictures are fetched through the backend for cameras bound to a widget only and never stored here.
  import { mdiHomeImportOutline, mdiPause, mdiPlay, mdiPower, mdiSkipNext, mdiWater, mdiWaterOff } from '@mdi/js';
  import { onDestroy } from 'svelte';
  import { dash, displayName, type DashBinding } from '../lib/dashboard.svelte';
  import { openDevice } from '../lib/devicesheet.svelte';
  import { t } from '../lib/i18n.svelte';
  import { VAC_STATE, artUrl, can, next, playPause, playing, vacuum, valve } from '../lib/media';
  import { control } from '../lib/dashboard.svelte';
  import { app } from '../lib/store.svelte';
  import { sinceText, valveRunning, valveText } from '../lib/entity-text';
  import MdiIcon from './MdiIcon.svelte';
  import P from './P.svelte';

  let { binding }: { binding: DashBinding } = $props();
  const id = $derived(binding.entity_id);
  const e = $derived(dash.entities[id]);
  const kind = $derived(binding.kind);
  const na = $derived(!e || e.state === 'unavailable' || e.state === 'unknown');
  const showName = $derived(binding.show_name !== false);
  const name = $derived(displayName(binding));
  const mpOff = $derived(!e || ['off', 'standby', 'unavailable', 'unknown'].includes(e.state));

  // Camera: one snapshot every 5 s, paused while the photo frame or a sheet hides nothing: simple tick.
  let tick = $state(Math.floor(Date.now() / 5000));
  let timer: ReturnType<typeof setInterval> | undefined;
  $effect(() => {
    if (kind !== 'camera') return;
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') tick = Math.floor(Date.now() / 5000);
    }, 5000);
    return () => clearInterval(timer);
  });
  onDestroy(() => clearInterval(timer));
  let camErr = $state(false);
  const vacText = $derived(e ? (e.state_text ?? (VAC_STATE[e.state] ? t(VAC_STATE[e.state]!) : e.state)) : '');
  const fanOn = $derived(e?.state === 'on');
  const open = $derived(valveRunning(e));
  const art = $derived(artUrl(e));
</script>

{#if kind === 'fan' || kind === 'valve'}
  <div class="rich" class:on={kind === 'fan' ? fanOn : open} class:na>
    <button type="button" class="main" onclick={() => openDevice(id)}>
      <!-- WCAG 2.5.3: the name read out is the visible name + state, then what a tap does. -->
      {#if !showName && !app.editing}<span class="sr-only">{name}</span>{/if}
      <span class="art icon"><MdiIcon icon={binding.icon} entity={e} entityId={id} size="2.6rem" /></span>
      <span class="txt">
        {#if showName || app.editing}<span class="name" class:name-off={!showName}>{name}</span>{/if}
        <span class="sub">{na ? (sinceText(e) ?? t('device.unavailable')) : kind === 'fan' ? (fanOn ? (e?.preset ?? (e?.percentage != null ? `${e.percentage}%` : t('device.on'))) : t('device.off')) : valveText(e)}</span>
      </span>
      <span class="sr-only">{t('rich.opens')}</span>
    </button>
    {#if !na}
      <div class="btns">
        {#if kind === 'fan'}
          <button type="button" class="rb" aria-pressed={fanOn} onclick={() => control(`fan.${fanOn ? 'turn_off' : 'turn_on'}`, id, {}, (v) => (v.state = fanOn ? 'off' : 'on'))} aria-label={fanOn ? t('media.turnOff') : t('media.turnOn')}><P d={mdiPower} size="2.2rem" /></button>
        {:else if open}
          <button type="button" class="rb" onclick={() => valve(id, 0)} aria-label={t('valve.close')}><P d={mdiWaterOff} size="2.2rem" /></button>
        {:else}
          <button type="button" class="rb" onclick={() => valve(id, 10)} aria-label={t('valve.minutes', { n: 10 })}><P d={mdiWater} size="2.2rem" /></button>
        {/if}
      </div>
    {/if}
  </div>
{:else if kind === 'camera'}
  <button type="button" class="rich cam" class:na onclick={() => openDevice(id)} aria-label={t('camera.open', { name })}>
    {#if !camErr}
      <img src="./api/camera/{id}/snapshot?t={tick}" alt="" onerror={() => (camErr = true)} onload={() => (camErr = false)} />
    {:else}<span class="noimg"><MdiIcon icon={binding.icon} entity={e} entityId={id} size="3rem" /><span>{t('camera.noImage')}</span></span>{/if}
    {#if showName || app.editing}<span class="camname" class:name-off={!showName}>{name}</span>{/if}
  </button>
{:else if kind === 'media_player'}
  <!-- A player is not black when on. Playing with a cover = the cover fills the tile (shaded top and
       bottom for the text and the buttons); on without a cover = paper with an accent edge; off = paper like the rest. -->
  <div class="rich media" class:on={!mpOff} class:cover={!!art && !mpOff} class:na>
    {#if art && !mpOff}<img class="bgart" src={art} alt="" /><span class="shade" aria-hidden="true"></span>{/if}
    <button type="button" class="main" onclick={() => openDevice(id)}>
      <!-- WCAG 2.5.3: the name read out is the visible name + state, then what a tap does. -->
      {#if !showName && !app.editing}<span class="sr-only">{name}</span>{/if}
      {#if art && mpOff}<img class="art" src={art} alt="" />{:else if !art}<span class="art icon"><MdiIcon icon={binding.icon} entity={e} entityId={id} size="2.6rem" /></span>{/if}
      <span class="txt">
        {#if showName || app.editing}<span class="name" class:name-off={!showName}>{name}</span>{/if}
        <span class="sub">{na ? (sinceText(e) ?? t('device.unavailable')) : mpOff ? t('device.off') : (e?.playing ?? t(`media.state.${e?.state}`))}</span>
      </span>
      <span class="sr-only">{t('rich.opens')}</span>
    </button>
    {#if !mpOff && !na}
      <div class="btns">
        {#if can(e, 'pause') || can(e, 'play')}
          <button type="button" class="rb" onclick={() => playPause(id)} aria-label={playing(e) ? t('media.pause') : t('media.play')}><P d={playing(e) ? mdiPause : mdiPlay} size="2.2rem" /></button>
        {/if}
        {#if can(e, 'next')}<button type="button" class="rb" onclick={() => next(id)} aria-label={t('media.next')}><P d={mdiSkipNext} size="2.2rem" /></button>{/if}
      </div>
    {/if}
  </div>
{:else}
  <div class="rich vac" class:on={e?.state === 'cleaning' || e?.state === 'returning'} class:na>
    <button type="button" class="main" onclick={() => openDevice(id)}>
      <!-- WCAG 2.5.3: the name read out is the visible name + state, then what a tap does. -->
      {#if !showName && !app.editing}<span class="sr-only">{name}</span>{/if}
      <span class="art icon"><MdiIcon icon={binding.icon} entity={e} entityId={id} size="2.6rem" /></span>
      <span class="txt">
        {#if showName || app.editing}<span class="name" class:name-off={!showName}>{name}</span>{/if}
        <span class="sub">{na ? (sinceText(e) ?? t('device.unavailable')) : vacText}{#if e?.battery !== null && e?.battery !== undefined}{` · ${e.battery}%`}{/if}</span>
      </span>
      <span class="sr-only">{t('rich.opens')}</span>
    </button>
    {#if !na}
      <div class="btns">
        {#if e?.state === 'cleaning' && can(e, 'pause')}
          <button type="button" class="rb" onclick={() => vacuum(id, 'pause')} aria-label={t('vacuum.pause')}><P d={mdiPause} size="2.2rem" /></button>
        {:else if can(e, 'start')}
          <button type="button" class="rb" onclick={() => vacuum(id, 'start')} aria-label={t('vacuum.start')}><P d={mdiPlay} size="2.2rem" /></button>
        {/if}
        {#if can(e, 'return_to_base') && e?.state !== 'docked'}
          <button type="button" class="rb" onclick={() => vacuum(id, 'return_to_base')} aria-label={t('vacuum.home')}><P d={mdiHomeImportOutline} size="2.2rem" /></button>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* Fills its cell of the widget's grid; a low cell drops the buttons (a tap opens the full sheet). */
  .rich {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    border-radius: var(--r-md);
    background: var(--paper);
    border: 0.12rem solid var(--rule);
    overflow: hidden;
    color: var(--ink);
  }
  .rich.on {
    background: var(--lit);
    color: var(--on-lit);
    border-color: var(--lit);
  }
  .rich.media.on {
    background: var(--paper);
    color: var(--ink);
    border: 0.25rem solid var(--lit);
  }
  .rich.media.cover {
    background: var(--hero);
    color: var(--on-hero);
    border-color: transparent;
  }
  .bgart {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* Gradients only (no blur on the Pi): dark under the name at the top and under the buttons at the bottom. */
  .shade {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      to bottom,
      color-mix(in srgb, var(--hero) 78%, transparent) 0%,
      color-mix(in srgb, var(--hero) 20%, transparent) 45%,
      color-mix(in srgb, var(--hero) 20%, transparent) 55%,
      color-mix(in srgb, var(--hero) 82%, transparent) 100%
    );
  }
  .cover .main,
  .cover .btns {
    z-index: 1;
  }
  .rich.na {
    border: 0.12rem dashed var(--ink-soft);
    color: var(--ink-soft);
  }
  .rich.na .sub {
    opacity: 1;
  }
  .main {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 1.2rem 1.3rem 5.4rem;
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .art {
    width: var(--tap-md);
    height: var(--tap-md);
    flex: none;
    border-radius: var(--r-sm);
    object-fit: cover;
  }
  .art.icon {
    display: grid;
    place-items: center;
  }
  .txt {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
  }
  .name {
    font-weight: 700;
    font-size: var(--fs-md);
    line-height: 1.2;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .sub {
    font-size: var(--fs-sm);
    opacity: 0.8;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .btns {
    position: absolute;
    left: 1rem;
    bottom: 0.8rem;
    display: flex;
    gap: 0.6rem;
  }
  .rb {
    width: var(--tap-md);
    height: var(--tap-md);
    display: grid;
    place-items: center;
    padding: 0;
    border-radius: 50%;
    border: 0.12rem solid currentColor;
    background: transparent;
    color: inherit;
  }
  .cam {
    padding: 0;
    background: var(--hero);
    color: var(--on-hero);
    display: block;
  }
  .cam img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .noimg {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 0.4rem;
    font-size: var(--fs-sm);
  }
  .camname {
    position: absolute;
    left: 0.8rem;
    bottom: 0.8rem;
    max-width: calc(100% - 1.6rem);
    padding: 0.3rem 0.9rem;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--hero) 70%, transparent);
    font-weight: 700;
    font-size: var(--fs-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Last, so they win over the rules above (a container query adds no specificity). */
  @container (max-height: 10rem) {
    .main {
      padding-bottom: 1.2rem;
      align-items: center;
    }
    .btns {
      display: none;
    }
  }
  @container (max-width: 13rem) {
    .art,
    .art.icon {
      display: none;
    }
  }
  /* Low and narrow: one line each, so nothing is sliced by the tile's edge. */
  @container (max-height: 5.4rem) and (max-width: 15rem) {
    .main {
      padding: 0.3rem 0.8rem;
    }
    .txt {
      gap: 0;
    }
    .name,
    .sub {
      font-size: var(--fs-xs);
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }
  }
  @container (min-height: 16rem) and (min-width: 26rem) {
    .art {
      width: 7rem;
      height: 7rem;
    }
    .name {
      font-size: var(--fs-lg);
    }
  }
  .rich.media.on :global(:focus-visible) {
    --focus: var(--on-hero);
  }
  .cam :global(:focus-visible) {
    --focus: var(--on-hero);
  }
  /* A narrow tile: a slightly smaller name, so one word ("Purificator") is not split. */
  @container (max-width: 15rem) {
    .name {
      font-size: var(--fs-sm);
    }
  }
</style>
