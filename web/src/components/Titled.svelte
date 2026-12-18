<script lang="ts">
  // A page block without a heading of its own (family members, agenda blocks): a title row above it when the family
  // gave it a visible title, and in edit mode (pencil to set one; a hidden title shows struck through).
  import type { Snippet } from 'svelte';
  import { titleEditable, titleOf } from '../lib/titles.svelte';
  import TitleButton from './TitleButton.svelte';

  let { id, children }: { id: string; children: Snippet } = $props();
  const tt = $derived(titleOf(id));
  const edit = $derived(titleEditable());
</script>

<div class="titled">
  {#if tt.show || edit}
    <header class="bt">
      <h2 class="block-title" class:name-off={!tt.show}>{tt.text}</h2>
      {#if edit}<TitleButton {id} />{/if}
    </header>
  {/if}
  <div class="tb">{@render children()}</div>
</div>

<style>
  .titled {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .bt {
    flex: none;
    min-height: var(--tap);
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .tb {
    flex: 1;
    min-height: 0;
  }
</style>
