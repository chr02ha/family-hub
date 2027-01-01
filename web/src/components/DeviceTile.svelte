<script lang="ts">
  import { control, dash, displayName, TOGGLES, type DashBinding } from '../lib/dashboard.svelte';
  import { aqiBand, entityText, sinceText } from '../lib/entity-text';
  import { t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';
  import MdiIcon from './MdiIcon.svelte';
  import { app } from '../lib/store.svelte';
  import { longpress } from '../lib/longpress';
  import { hasHistory, holdFor, openHistory } from '../lib/moreinfo.svelte';

  // onpress replaces the default tap (the plan's room board keeps each item's own tap setting).
  let { binding, ondim, onpress }: { binding: DashBinding; ondim: (entityId: string) => void; onpress?: (() => void) | undefined } = $props();

  const e = $derived(dash.entities[binding.entity_id]);
  const toggles = $derived(TOGGLES.includes(binding.kind ?? ''));
  const on = $derived(toggles && !!e && e.state !== 'off' && e.state !== 'unavailable' && e.state !== 'unknown');
  const unavailable = $derived(!e || e.state === 'unavailable' || e.state === 'unknown');
  const canDim = $derived(e?.kind === 'light' && !!e.dimmable && !unavailable);
  const showName = $derived(binding.show_name !== false);
  const sub = $derived(
    unavailable ? (sinceText(e) ?? t('device.unavailable'))
    : !toggles ? entityText(e)
    : on && e?.playing ? e.playing
    : on ? (canDim && e?.brightness_pct != null ? `${e.brightness_pct}%` : t('device.on'))
    : t('device.off'),
  );

  function toggle(): void {
    if (onpress) return onpress();
    // A sensor has nothing to switch: a tap shows its history (long press does it on everything).
    if (!toggles && hasHistory(binding.entity_id)) return openHistory(binding.entity_id);
    if (unavailable || !toggles) return;
    void control(`${binding.kind}.toggle`, binding.entity_id, {}, (v) => {
      v.state = v.state === 'on' ? 'off' : 'on';
    });
  }
</script>

<div class="tile" class:on class:na={unavailable} class:dimmable={canDim && !app.editing}>
  <button type="button" class="main" onclick={toggle} use:longpress={holdFor(binding.entity_id)} disabled={unavailable && toggles} aria-label={showName ? undefined : `${displayName(binding)}${sub ? `, ${sub}` : ''}`}>
    <span class="icon"><MdiIcon icon={binding.icon} entity={e} entityId={binding.entity_id} size="var(--ic)" /></span>
    <span class="txt">
      {#if showName || app.editing}<span class="name" class:name-off={!showName}>{displayName(binding)}</span>{/if}
      <span class="sub" class:val={!toggles && !unavailable}>{sub}</span>
      {#if e?.device_class === 'aqi' && !unavailable && Number.isFinite(Number(e.state))}<span class="advice">{t(`air.advice.${aqiBand(Number(e.state))}`)}</span>{/if}
    </span>
  </button>
  <!-- Not in edit mode: the drag grip sits in that corner, and a tap there edits the item. -->
  {#if canDim && !app.editing}
    <button type="button" class="dim" onclick={() => ondim(binding.entity_id)} aria-label={t('dimmer.title')}>
      <Icon name="sliders" size={24} />
    </button>
  {/if}
  {#if on && canDim && e?.brightness_pct != null}
    <div class="bar"><div style:width="{e.brightness_pct}%"></div></div>
  {/if}
</div>

<style>
  .advice {
    font-size: var(--fs-sm);
    opacity: 0.8;
    line-height: 1.25;
  }
  /* Fills its cell of the widget's grid; what it shows follows the cell (container queries on .cell):
     icon and name grow in a big cell, a low cell drops the state line, a tiny one puts the icon beside the name. */
  .tile {
    position: relative;
    height: 100%;
    min-height: 0;
    border-radius: var(--r-md);
    background: var(--paper);
    border: 0.12rem solid var(--rule);
    overflow: hidden;
    --ic: clamp(2rem, 22cqmin, 4.6rem);
  }
  .tile.on {
    background: var(--lit);
    color: var(--on-lit);
    border-color: var(--lit);
  }
  .tile.na {
    border-style: dashed;
    border-color: var(--ink-soft);
    color: var(--ink-soft);
  }
  .tile.na .sub {
    opacity: 1;
  }
  .main {
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: clamp(0.8rem, 7cqmin, 1.6rem) clamp(0.9rem, 7cqmin, 1.6rem);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.35rem;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .icon {
    margin-bottom: auto;
  }
  .txt {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    max-width: 100%;
  }
  .name {
    font-weight: 700;
    font-size: clamp(var(--fs-sm), 8cqmin, var(--fs-lg));
    line-height: 1.15;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .sub {
    font-size: clamp(var(--fs-sm), 6cqmin, var(--fs-md)); /* a state read at a glance ("Oprit", "80%") */
    opacity: 0.7;
    /* a long "now playing" line stays on two lines */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  /* A sensor's value is what the tile is for: display digits that grow with the cell. */
  .sub.val {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: clamp(var(--fs-md), 15cqmin, var(--fs-2xl));
    line-height: 1.05;
    opacity: 1;
  }
  .dim {
    position: absolute;
    top: 0.7rem;
    right: 0.7rem;
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: transparent;
  }
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 0.45rem;
    background: color-mix(in srgb, var(--on-hero) 20%, transparent);
  }
  .bar div {
    height: 100%;
    background: var(--paper);
  }
  /* Last, so they win over the rules above (a container query adds no specificity). */
  @container (max-height: 9.5rem) {
    .name {
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }
    .advice {
      display: none;
    }
  }
  /* A low and wide cell: icon beside the text, one line each. */
  @container (max-height: 7.4rem) and (min-width: 13rem) {
    .main {
      flex-direction: row;
      align-items: center;
      gap: 0.8rem;
    }
    .icon {
      margin: 0;
    }
    .txt {
      min-width: 0;
    }
    /* the sliders button sits at the right edge, centred, beside the text (never over it) */
    .tile.dimmable .main {
      padding-right: calc(max(var(--tap-sm), 44px) + 0.8rem);
    }
    .dim {
      top: 0;
      bottom: 0;
      right: 0.4rem;
      margin: auto 0;
      width: max(var(--tap-sm), 44px); /* never under 44 px (phones: 1rem = 12.5 px) */
      height: max(var(--tap-sm), 44px);
    }
    .name,
    .sub {
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }
  }
  /* Low and wide, but tall enough: a long name takes two lines. */
  @container (min-height: 5.5rem) and (max-height: 7.4rem) and (min-width: 13rem) {
    .name {
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  }
  /* A low and narrow cell: icon on top, the name on one line under it, no state line (the colour says on / off). */
  @container (max-height: 7.4rem) and (max-width: 13rem) {
    .main {
      padding: 0.6rem 0.8rem;
      gap: 0.1rem;
    }
    .tile {
      --ic: 1.8rem;
    }
    .name {
      -webkit-line-clamp: 1;
      line-clamp: 1;
    }
    .sub:not(.val) {
      display: none;
    }
    .dim {
      top: 0.2rem;
      right: 0.2rem;
      width: max(var(--tap-sm), 44px); /* never under 44 px (phones: 1rem = 12.5 px) */
      height: max(var(--tap-sm), 44px);
    }
  }
  /* A very low and narrow cell (a small block, ~1 row of the screen grid): icon beside one line, the value instead of
     the name when the item has one (the name stays in the accessible name). */
  @container (max-height: 5.4rem) and (max-width: 13rem) {
    .main {
      flex-direction: row;
      align-items: center;
      gap: 0.5rem;
      padding: 0.4rem 0.6rem;
    }
    .tile {
      --ic: 1.6rem;
    }
    .icon {
      margin: 0;
    }
    .txt {
      min-width: 0;
    }
    .txt:has(.val) .name {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .name {
      font-size: var(--fs-xs);
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
    .tile.dimmable .icon {
      display: none;
    }
    .tile.dimmable .main {
      padding-right: calc(max(var(--tap-sm), 44px) + 0.2rem);
    }
    .dim {
      top: 0;
      bottom: 0;
      margin: auto 0;
    }
  }
  /* A very low tile on a small wall: the whole name matters more than the icon and the state line
     (the colour already says on / off, and the accessible name keeps the state). */
  @container (max-height: 5.4rem) and (max-width: 15rem) {
    .tile.dimmable .icon {
      display: none;
    }
    .tile.dimmable .sub:not(.val) {
      display: none;
    }
    .tile.dimmable .name {
      font-size: var(--fs-xs);
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  }
</style>
