<script lang="ts">
  // One device or sensor in the icon row above the floor plans. Icon tap: toggle / activate (lights,
  // switches, TV, scenes), thermostat sheet (climate), nothing (sensors). The caption opens the dimmer for
  // dimmable lights. In edit mode a tap opens the icon editor and the chip is the drag handle.
  import { openDevice, SHEET_KINDS } from '../lib/devicesheet.svelte';
  import { longpress } from '../lib/longpress';
  import { hasHistory, holdFor, openHistory } from '../lib/moreinfo.svelte';
  import { dash, displayName, isActive, tapToggle, type DashBinding } from '../lib/dashboard.svelte';
  import { entityText } from '../lib/entity-text';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import MdiIcon from './MdiIcon.svelte';

  let { binding, onmore, onedit }: { binding: DashBinding; onmore: (entityId: string) => void; onedit: (b: DashBinding) => void } = $props();

  const e = $derived(dash.entities[binding.entity_id]);
  const na = $derived(!e || e.state === 'unavailable');
  const value = $derived(binding.kind === 'sensor' || binding.kind === 'climate' ? entityText(e) : '');
  const name = $derived(displayName(binding));
  const dimmable = $derived(e?.kind === 'light' && !!e.dimmable && !na);
  // Name hidden: nothing under the icon on the wall; in edit mode it stays visible, struck through, so it can be found.
  const showName = $derived(binding.show_name !== false);

  // In edit mode the chip is also the drag handle: a release after a drag is not a tap.
  let downAt: [number, number] | null = null;
  function tap(ev: MouseEvent): void {
    if (app.editing) {
      const moved = downAt && Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 8;
      if (!moved) onedit(binding);
      return;
    }
    if (binding.kind === 'climate') return onmore(binding.entity_id);
    if (SHEET_KINDS.includes(binding.kind ?? '')) return openDevice(binding.entity_id);
    // Nothing to switch (a sensor): a tap shows its history, like the long press does on everything.
    if (!tapToggle(binding.entity_id) && hasHistory(binding.entity_id)) openHistory(binding.entity_id);
  }
</script>

<div class="chip" class:on={isActive(e)} class:na data-sort-id={binding.id}>
  <button
    type="button"
    class="ic"
    data-sort-handle={app.editing ? '' : undefined}
    onpointerdown={(ev) => (downAt = [ev.clientX, ev.clientY])}
    onclick={tap}
    use:longpress={holdFor(binding.entity_id)}
    aria-label={value ? `${name}: ${value}` : e?.playing ? `${name}: ${e.playing}` : name}
    title={e?.playing ?? undefined}
    aria-pressed={binding.kind === 'light' || binding.kind === 'switch' || binding.kind === 'media_player' ? isActive(e) : undefined}
  >
    <!-- Sensors and thermostats show their value inside the circle (below the icon it would push the
         names of the row out of line); the size steps down for long values so it stays inside. -->
    {#if value}<span class="val" class:mid={value.length > 4} class:long={value.length > 6}>{value}</span>
    {:else}<MdiIcon icon={binding.icon} entity={e} entityId={binding.entity_id} size="calc(2.2rem * var(--k, 1))" />{/if}
  </button>
  <!-- Every chip has its name. A dimmable light's name is a button with the same sliders icon as the tiles (it opens
       the dimmer), not an underline. -->
  {#if dimmable && !app.editing}
    <button type="button" class="cap link" class:bare={!showName} onclick={() => onmore(binding.entity_id)} aria-label={`${t('dimmer.title')}: ${name}`}>
      {#if showName}<span class="nm">{name}</span>{/if}<Icon name="sliders" size={showName ? 14 : 20} />
    </button>
  {:else if showName || app.editing}
    <span class="cap" class:name-off={!showName}>{name}</span>
  {/if}
</div>

<style>
  /* --k: the size the icon row gives its chips (GroupBlock); the name keeps the text size. */
  .chip {
    flex: none;
    width: calc(7.4rem * var(--k, 1));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
  }
  .ic {
    width: calc(var(--tap-md) * var(--k, 1));
    height: calc(var(--tap-md) * var(--k, 1));
    display: grid;
    place-items: center;
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
  }
  /* On = filled + a second ring, so the state does not depend on colour alone (also in the contrast palette). */
  .chip.on .ic {
    background: var(--lit);
    border-color: var(--lit);
    color: var(--on-lit);
    box-shadow: 0 0 0 0.2rem var(--wall), 0 0 0 0.38rem var(--ink);
  }
  .chip.na .ic {
    border-style: dashed;
    border-color: var(--ink-soft);
    color: var(--ink-soft);
  }
  .chip.na .cap {
    color: var(--ink-soft);
  }
  /* Names wrap to two lines (line-clamp, never cut mid-word with an ellipsis on one line). */
  .cap {
    max-width: 100%;
    min-height: var(--tap-sm);
    padding: 0.2rem;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    border: 0;
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--fs-xs);
    line-height: 1.2;
    text-align: center;
  }
  .val {
    max-width: calc(4.2rem * var(--k, 1));
    overflow: hidden;
    font-family: var(--font-display);
    font-size: max(var(--fs-xs), calc(var(--fs-md) * var(--k, 1)));
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  .val.mid {
    font-size: max(var(--fs-xs), calc(var(--fs-sm) * var(--k, 1)));
  }
  .val.long {
    font-size: max(var(--fs-xs), calc(var(--fs-xs) * var(--k, 1)));
  }
  .cap.link {
    width: 100%;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    gap: 0.3rem;
    color: var(--ink);
  }
  .cap.link .nm {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  /* Name hidden on a dimmable light: the sliders icon alone, still a 2.8rem target. */
  .cap.link.bare {
    align-items: center;
  }
  .cap.link :global(svg) {
    flex: none;
    margin-top: 0.15rem;
  }
</style>
