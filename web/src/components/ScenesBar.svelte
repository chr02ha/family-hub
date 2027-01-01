<script lang="ts">
  import { control, displayName, type DashBinding } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { sortable } from '../lib/sortable';
  import { app } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import { mdiPencilOutline } from '@mdi/js';

  // Edit mode: scenes are reordered by their handle (onorder = live preview, onsave = once on release).
  let { scenes, onorder = () => {}, onsave = () => {}, onedit, fill = true }: { scenes: DashBinding[]; fill?: boolean; onorder?: (ids: number[]) => void; onsave?: (ids: number[]) => void; onedit?: (b: DashBinding) => void } = $props();
  let flash = $state<string | null>(null);
  const flashed = $derived(scenes.find((b) => b.entity_id === flash) ?? null);

  async function run(b: DashBinding): Promise<void> {
    flash = b.entity_id;
    await control(`${b.entity_id.split('.')[0]}.turn_on`, b.entity_id);
    setTimeout(() => (flash = null), 1400);
  }
</script>

<section class="bar" class:fill class:editing={app.editing} aria-label={t('home.scenes')} use:sortable={{ enabled: app.editing, ids: scenes.map((b) => b.id), onchange: onorder, ondrop: onsave }}>
  {#each scenes as b (b.id)}
    <div class="sc" data-sort-id={b.id}>
      {#if app.editing}<button type="button" class="sort-handle" data-sort-handle aria-label={t('edit.drag', { name: displayName(b) })}>⠿</button>{/if}
      <!-- The name stays visible while confirming ("✓ Good night"), so you see which scene ran. -->
      <!-- Edit mode: the scene button itself opens its editor (a pencil badge says so) instead of a
           third button next to the grip. -->
      <button type="button" class="scene" class:done={flash === b.entity_id} onclick={() => (app.editing && onedit ? onedit(b) : run(b))}
        aria-label={app.editing && onedit ? t('groups.editItem', { name: displayName(b) }) : b.show_name === false ? displayName(b) : undefined}>
        <Icon name={flash === b.entity_id ? 'check' : 'scene'} size={26} />
        {#if b.show_name !== false || app.editing}<span class:name-off={b.show_name === false}>{displayName(b)}</span>{/if}
        {#if app.editing && onedit}<svg class="pen" viewBox="0 0 24 24" aria-hidden="true"><path d={mdiPencilOutline} fill="currentColor" /></svg>{/if}
      </button>
    </div>
  {/each}
  <p class="sr" role="status">{flashed ? t('scene.activatedName', { name: displayName(flashed) }) : ''}</p>
</section>

<style>
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    padding: 1.4rem 1.6rem;
    border-radius: var(--r-md);
    background: var(--paper); /* an ordinary card (the black hero is for "Next up" only) */
    align-content: flex-start;
  }
  /* Alone in its widget: the dark bar fills it; next to tiles or charts it is only as tall as its buttons. */
  .bar.fill {
    min-height: 100%;
  }
  /* The wall: a low block shrinks the padding, not the buttons (centred in what is left, scrolling if even they
     do not fit). */
  @media (min-width: 768px) and (min-height: 600px) and (orientation: landscape), (min-width: 1101px) and (min-height: 600px) {
    .bar.fill {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
    }
    .bar.fill:not(.editing) {
      padding-block: 0;
      align-content: safe center;
    }
    .bar.fill .scene {
      min-height: var(--tap);
    }
  }
  /* Edit mode: the widget gets its title row and every scene a grip and a pencil; one compact,
     swipeable row keeps the buttons whole inside a 2-row block. */
  .bar.editing {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding: var(--sp-2) var(--sp-3);
  }
  .bar.editing .sc {
    flex: none;
  }
  .bar.editing .scene {
    min-height: var(--tap);
  }
  .pen {
    width: 1.4rem;
    height: 1.4rem;
    opacity: 0.7;
  }
  .sc {
    display: flex;
    align-items: center;
    gap: 0.2rem;
  }
  .scene {
    min-height: var(--tap-lg);
    padding: 0 2rem;
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
    border: 0.12rem solid color-mix(in srgb, var(--ink) 30%, transparent);
    border-radius: var(--r-lg);
    background: transparent;
    color: var(--ink);
    font-weight: 700;
    font-size: var(--fs-md);
  }
  .scene:active,
  .scene.done {
    background: var(--ink);
    color: var(--paper);
  }
  /* Phones: one swipeable row of scene buttons instead of a tall dark block (one scene per line). */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .bar {
      flex-wrap: nowrap;
      overflow-x: auto;
      gap: 0.6rem;
      padding: 0.8rem;
      border-radius: var(--r-md);
    }
    .sc {
      flex: none;
    }
    .scene {
      min-height: var(--tap-md);
      padding: 0 1.4rem;
      font-size: var(--fs-sm);
    }
  }
</style>
