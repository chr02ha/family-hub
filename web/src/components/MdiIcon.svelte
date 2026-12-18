<script lang="ts">
  // One Material Design icon from the curated map (lib/mdi.ts). Decorative: the button around it carries the label.
  import type { EntityView } from '../lib/dashboard.svelte';
  import { iconPath } from '../lib/mdi';

  let { icon = null, entity, entityId = '', size = '1.9rem' }: { icon?: string | null; entity?: EntityView; entityId?: string; size?: string } = $props();
  const d = $derived(iconPath(icon, entity, entityId));
</script>

<svg viewBox="0 0 24 24" style:width={size} style:height={size} aria-hidden="true"><path {d} fill="currentColor" /></svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
