<script lang="ts">
  // One empty state for every block: a soft icon, one line,
  // and, outside edit mode, an "Add" button that turns edit mode on (the wall asks the parent PIN) instead of telling
  // the user where the pencil is.
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import MdiIcon from './MdiIcon.svelte';

  let { text, icon = 'mdi:inbox-outline', action = false, compact = false, onadd, title, button }: { text: string; icon?: string; action?: boolean; compact?: boolean; onadd?: () => void; title?: string; button?: { label: string; onclick: () => void } } = $props();
</script>

<div class="empty" class:compact role="status">
  <span class="ic" aria-hidden="true"><MdiIcon {icon} size={compact ? '1.6rem' : '2.2rem'} /></span>
  {#if title}<h2>{title}</h2>{/if}
  <p>{text}</p>
  {#if button}<button type="button" class="fh-btn primary" onclick={button.onclick}>{button.label}</button>{/if}
  {#if action && !app.editing && !app.arranging}
    <button type="button" class="fh-btn" onclick={() => ((app.afterEdit = onadd ?? null), (app.wantEdit = true))}>{t('empty.add')}</button>
  {/if}
</div>

<style>
  h2 {
    margin: 0;
    font-size: var(--fs-md);
    color: var(--ink);
  }
  .empty {
    grid-column: 1 / -1; /* inside a grid list (post-its) it spans the row instead of one narrow cell */
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--sp-2);
    padding: var(--sp-3) 0;
    color: var(--ink-soft);
  }
  .empty.compact {
    flex-direction: row;
    align-items: center;
    padding: var(--sp-1) 0;
  }
  .ic {
    display: inline-grid;
    opacity: 0.6;
  }
  p {
    margin: 0;
    font-size: var(--fs-sm);
    line-height: 1.4;
  }
  .fh-btn {
    min-height: var(--tap);
  }
</style>
