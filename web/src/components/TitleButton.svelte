<script lang="ts">
  // Edit mode: the pencil of a widget (next to its title, or `float` in its corner for widgets without a title row);
  // opens the widget sheet (title, own settings, hide). The same pencil on every widget.
  import { t } from '../lib/i18n.svelte';
  import { hasTitle, titleOf } from '../lib/titles.svelte';
  import { widgetName } from '../lib/widgets.svelte';
  import BlockTitleSheet from './BlockTitleSheet.svelte';
  import ItemEdit from './ItemEdit.svelte';

  let { id, float = false, corner = 'tr' }: { id: string; float?: boolean; corner?: 'tr' | 'br' } = $props();
  let open = $state(false);
  const text = $derived(hasTitle(id) ? titleOf(id).text : widgetName(id));
</script>

<ItemEdit name={text} label={t('titles.edit', { name: text })} inline={!float} {corner} onclick={() => (open = true)} />
{#if open}<BlockTitleSheet {id} onclose={() => (open = false)} />{/if}
