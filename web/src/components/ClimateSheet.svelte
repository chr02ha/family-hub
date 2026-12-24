<script lang="ts">
  import { dialog } from '../lib/dialog';
  import { portal } from '../lib/portal';
  // Thermostat opened from the icon row or a floor plan (same card as on the Home page).
  import { dash, type DashBinding } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import ClimateCard from './ClimateCard.svelte';

  let { entityId, onclose }: { entityId: string; onclose: () => void } = $props();
  const binding = $derived<DashBinding>(
    dash.bindings.find((b) => b.entity_id === entityId && b.presets?.length) ?? dash.bindings.find((b) => b.entity_id === entityId) ?? { id: -1, entity_id: entityId, label: null, kind: 'climate', icon: null, show_name: true, group_id: 0, display: null, sort_order: 0 },
  );
</script>

<div class="scrim" role="presentation" onclick={onclose} use:portal></div>
<div class="sheet" role="dialog" aria-modal="true" aria-label={dash.entities[entityId]?.name ?? entityId} use:portal use:dialog={onclose}>
  <button type="button" class="fh-btn close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
  <ClimateCard {binding} />
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  .sheet {
    position: fixed;
    inset: 0;
    margin: auto; /* not translate(-50%): text stays on whole pixels */
    height: fit-content;
    width: 34rem;
    max-width: calc(100vw - 2rem);
    padding: 4.6rem 1.4rem 1.4rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .close {
    position: absolute;
    top: 0.8rem;
    right: 0.8rem;
    border: 0;
  }
</style>
