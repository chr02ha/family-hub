<script lang="ts">
  // Icon picker: "automatic" (HA-like default for the entity) or one of the curated mdi icons.
  import type { EntityView } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { ICON_NAMES } from '../lib/mdi';
  import MdiIcon from './MdiIcon.svelte';

  let { value = $bindable(null), entity, entityId = '' }: { value: string | null; entity?: EntityView; entityId?: string } = $props();
</script>

<div class="grid" role="radiogroup" aria-label={t('plans.icon')}>
  <button type="button" role="radio" aria-checked={value === null} class:on={value === null} onclick={() => (value = null)} aria-label={t('plans.iconAuto')}>
    <MdiIcon {entity} {entityId} />
    <small>{t('plans.iconAutoShort')}</small>
  </button>
  {#each ICON_NAMES as n (n)}
    <button type="button" role="radio" aria-checked={value === `mdi:${n}`} class:on={value === `mdi:${n}`} onclick={() => (value = `mdi:${n}`)} aria-label={n}>
      <MdiIcon icon={`mdi:${n}`} />
    </button>
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(3.8rem, 1fr));
    gap: 0.4rem;
    max-height: 17rem;
    overflow-y: auto;
  }
  button {
    min-height: var(--tap);
    display: grid;
    place-items: center;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
  }
  button.on {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
  }
  small {
    font-size: var(--fs-xs);
    font-weight: 700;
  }
</style>
