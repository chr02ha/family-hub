<script lang="ts">
  // Adds lights, switches, scenes, thermostats, media players and sensors to ONE device widget (`group`). See EntityPicker.
  // SECURITY: the server checks the entity again (offered, allowed kind, limits) and that the widget exists.
  import { api } from '../lib/api';
  import { dash, loadDashboard, type DeviceGroup } from '../lib/dashboard.svelte';
  import { groupTitle } from '../lib/groups.svelte';
  import { loadStats } from '../lib/insights.svelte';
  import { t } from '../lib/i18n.svelte';
  import EntityPicker, { type CatEntity } from './EntityPicker.svelte';

  let { group, ondone }: { group: DeviceGroup; ondone: () => void } = $props();
  const KINDS = ['light', 'switch', 'media_player', 'scene', 'climate', 'sensor', 'binary_sensor', 'vacuum', 'camera', 'script', 'fan', 'valve'];
  const items = $derived(dash.bindings.filter((b) => b.group_id === group.id));
  const boundByEntity = $derived(new Map(items.map((b) => [b.entity_id, b])));
  // A widget that holds only charts gets new sensors (with a unit: chartable) as charts too.
  const chartsOnly = $derived(items.length > 0 && items.every((b) => b.display === 'chart'));

  async function toggle(e: CatEntity, added: boolean): Promise<void> {
    const existing = boundByEntity.get(e.entity_id);
    if (added && existing) await api(`/admin/bindings/${existing.id}`, { method: 'DELETE', body: {} });
    else {
      const chart = chartsOnly && e.kind === 'sensor' && !!e.unit;
      await api('/admin/bindings', { method: 'POST', body: chart ? { entity_id: e.entity_id, group: group.id, display: 'chart' } : { entity_id: e.entity_id, group: group.id } });
    }
    await Promise.all([loadDashboard(), loadStats()]);
  }
</script>

<EntityPicker
  title={t('groups.addTo', { name: groupTitle(group) })}
  include={(e) => KINDS.includes(e.kind)}
  groupOf={(e) => e.kind}
  groupLabel={(k) => t(`devices.kind.${k}`)}
  order={KINDS}
  describe={(e) => t(`devices.kind.${e.kind}`)}
  isAdded={(e) => boundByEntity.has(e.entity_id)}
  ontoggle={toggle}
  {ondone}
/>
