<script lang="ts">
  // A camera on the whole screen: live MJPEG through the backend when the camera has a stream, else the
  // snapshot every 5 s. Closes with the button, Escape, or by itself after 5 minutes (no stream left open).
  // COMPLIANCE: nothing is stored; the picture exists only while this view is open.
  import { dialog } from '../lib/dialog';
  import { onDestroy } from 'svelte';
  import { control, dash } from '../lib/dashboard.svelte';
  import { selectOption } from '../lib/media';
  import { t } from '../lib/i18n.svelte';
  import { portal } from '../lib/portal';

  let { entityId, onclose, alert = false }: { entityId: string; onclose: () => void; alert?: boolean } = $props();
  // Companions linked in the item sheet: privacy switch, night vision.
  const links = $derived(dash.bindings.find((b) => b.entity_id === entityId && b.links)?.links ?? null);
  const priv = $derived(links?.privacy ? dash.entities[links.privacy] : undefined);
  const night = $derived(links?.night ? dash.entities[links.night] : undefined);
  const e = $derived(dash.entities[entityId]);
  let tick = $state(Date.now());
  let failed = $state(false);
  const timer = setInterval(() => (tick = Date.now()), 5000);
  // A camera brought up by its sensor closes after a minute; one opened by hand after 5.
  // svelte-ignore state_referenced_locally
  const stop = setTimeout(() => onclose(), alert ? 60_000 : 5 * 60_000);
  onDestroy(() => {
    clearInterval(timer);
    clearTimeout(stop);
  });
  // svelte-ignore state_referenced_locally
  const live = !!dash.entities[entityId]?.stream;
  const src = $derived(live && !failed ? `./api/camera/${entityId}/stream` : `./api/camera/${entityId}/snapshot?t=${tick}`);
  // A stream can connect and never send a frame (no error event): fall back to pictures after 10 s.
  let img = $state<HTMLImageElement>();
  let shown = $state(false);
  $effect(() => {
    const since = Date.now();
    const poll = setInterval(() => {
      if (img?.naturalWidth) shown = true;
      else if (live && !failed && Date.now() - since >= 10_000) failed = true;
      else return;
      if (shown) clearInterval(poll);
    }, 250);
    return () => clearInterval(poll);
  });
</script>

<svelte:window onkeydown={(ev) => ev.key === 'Escape' && onclose()} />
<div class="camfull" role="dialog" aria-modal="true" aria-label={e?.name ?? entityId} use:portal use:dialog>
  <img bind:this={img} {src} alt={t('camera.alt', { name: e?.name ?? entityId })} onerror={() => (failed = true)} />
  {#if !shown}<span class="wait">{t('plans.loading')}</span>{/if}
  <div class="bar">
    <span class="name">{e?.name ?? entityId}{#if live && !failed && shown}<span class="live">● {t('camera.live')}</span>{/if}</span>
    <span class="acts">
      {#if priv}
        <button type="button" class="fh-btn shut" aria-pressed={priv.state === 'on'}
          onclick={() => control(`switch.${priv.state === 'on' ? 'turn_off' : 'turn_on'}`, priv.entity_id, {}, (v) => (v.state = v.state === 'on' ? 'off' : 'on'))}>
          {priv.state === 'on' ? t('camera.privacyOff') : t('camera.privacyOn')}
        </button>
      {/if}
      {#if night?.presets?.length}
        {#each night.presets as o (o)}
          <button type="button" class="fh-btn shut" class:on={night.state === o} aria-pressed={night.state === o} onclick={() => selectOption(night.entity_id, o)}>{t('camera.night')}: {o}</button>
        {/each}
      {/if}
      <button type="button" class="fh-btn shut" onclick={onclose}>{t('admin.close')}</button>
    </span>
  </div>
</div>

<style>
  .camfull {
    position: fixed;
    inset: 0;
    z-index: var(--z-sheet);
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    background: var(--hero);
    color: var(--on-hero);
    width: 100vw;
    height: 100vh;
    height: 100dvh;
  }
  .wait {
    position: absolute;
    top: 45%;
    left: 0;
    right: 0;
    text-align: center;
    font-size: var(--fs-md);
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.2rem 2rem;
  }
  .name {
    font-size: var(--fs-lg);
    font-weight: 700;
  }
  .live {
    margin-left: 1rem;
    color: var(--danger);
    font-size: var(--fs-sm);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
  }
  .shut.on,
  .shut[aria-pressed='true'] {
    background: var(--lit);
    color: var(--on-lit);
  }
  .shut {
    min-height: var(--tap-lg);
    min-width: 10rem;
    background: var(--paper);
    color: var(--ink);
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 500px) {
    /* base.css gives ordinary mobile dialogs margins; full screen camera must cover the whole HA webview. */
    .camfull {
      width: 100vw !important;
      max-width: none !important;
      max-height: none !important;
    }
  }
  .camfull :global(:focus-visible) {
    --focus: var(--on-hero);
  }
</style>
