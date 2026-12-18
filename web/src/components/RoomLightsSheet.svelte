<script lang="ts">
  // Tap on a room of a floor plan: asks before turning off the lights of that room that are on.
  // SECURITY: each light goes through the same allowlisted control call as its own plan icon (the server accepts it only
  // for entities on a plan with a tap action); nothing is switched without the confirmation.
  import { control, dash } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { name, lights, onclose }: { name: string; lights: string[]; onclose: () => void } = $props();
  const lit = $derived(lights.filter((id) => dash.entities[id]?.state === 'on'));

  function off(): void {
    for (const id of lit) void control('light.turn_off', id, {}, (v) => (v.state = 'off'));
    onclose();
  }
</script>

<SheetFrame label={name} {onclose} editOnly={false}>
  <h2>{name}</h2>
  {#if lit.length}
    <p class="q">{t('plans.roomLightsQ', { n: lit.length })}</p>
    <ul>
      {#each lit as id (id)}<li>{dash.entities[id]?.name ?? id}</li>{/each}
    </ul>
    <div class="fh-row actions">
      <button type="button" class="fh-btn primary" onclick={off}>{t('plans.roomLightsOff')}</button>
      <button type="button" class="fh-btn" onclick={onclose}>{t('plans.cancel')}</button>
    </div>
  {:else}
    <p class="q">{t('plans.roomNoLights')}</p>
  {/if}
</SheetFrame>

<style>
  .q {
    font-size: var(--fs-md);
    margin: 0.6rem 0;
  }
  ul {
    margin: 0 0 1rem;
    padding-left: 1.6rem;
    font-size: var(--fs-md);
  }
  .actions {
    justify-content: space-between;
  }
</style>
