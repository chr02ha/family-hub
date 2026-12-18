<script lang="ts">
  // Edit mode on the Notes page: which HA To-do list feeds the post-its (the only list source that
  // can be chosen, here rather than in the settings). "Automatic" = the server's notes list (created once if missing).
  // SECURITY: admin session (edit mode); the server only accepts a `todo.*` entity id (settings.ts).
  import { api } from '../lib/api';
  import { loadNotes } from '../lib/agenda.svelte';
  import { showToast } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app, type Settings } from '../lib/store.svelte';
  import Select from './Select.svelte';

  let lists = $state<Array<{ entity_id: string; name: string }>>([]);
  $effect(() => {
    api<{ entities: typeof lists }>('/admin/ha-entities?domain=todo')
      .then((r) => (lists = r.entities))
      .catch(() => (lists = []));
  });
  async function choose(v: string): Promise<void> {
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: { todo_notes: v === 'auto' ? null : v } });
      setTimeout(() => void loadNotes(), 400); // the new list's items arrive from HA right after
    } catch {
      showToast('admin.saveError');
    }
  }
</script>

<Select label={t('notes.source')} value={app.settings.todo_notes ?? 'auto'} onchange={choose}
  options={[{ value: 'auto', label: t('notes.sourceAuto') }, ...lists.map((l) => ({ value: l.entity_id, label: l.name }))]} />
