<script lang="ts">
  // The photo frame as a widget, placed and sized like any other. The same server-rendered
  // slides as the ambient photo frame (`/api/frame/next`, no file names, no metadata), crossfaded every
  // `photo_widget.interval_s`; the look: no frame, a thin line, a white mat (passe-partout), black or wood.
  // A tap starts the full photo frame (not in edit mode). Nothing is fetched while the page is hidden.
  // COMPLIANCE: family photos, shown on the family's own screens only; nothing is stored in the browser.
  import { onDestroy, onMount } from 'svelte';
  import { api } from '../lib/api';
  import { openFrame } from '../lib/home.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import EmptyState from './EmptyState.svelte';

  type Slide = { id: string; layout: string };
  let layers = $state<[string | null, string | null]>([null, null]);
  let front = $state(0);
  let empty = $state(false);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let alive = true;
  const look = $derived(app.settings.photo_widget);

  async function advance(): Promise<void> {
    if (!document.hidden) {
      try {
        const r = await api<{ slide: Slide | null; count: number }>('/frame/next');
        empty = !r.slide;
        if (r.slide && alive) {
          const url = `./api/frame/image/${r.slide.id}`;
          await new Promise<void>((done) => {
            const im = new Image();
            im.onload = im.onerror = () => done();
            im.src = url; // preload, then swap layers: a crossfade
          });
          const back = 1 - front;
          layers[back] = url;
          front = back;
        }
      } catch {
        /* keep the current photo (offline, rate limited) */
      }
    }
    if (alive) timer = setTimeout(advance, Math.max(10, look.interval_s) * 1000);
  }
  onMount(() => void advance());
  onDestroy(() => {
    alive = false;
    if (timer) clearTimeout(timer);
  });
</script>

{#if empty}
  <EmptyState text={t('photo.empty')} icon="mdi:image-outline" />
{:else}
  <button type="button" class="pw b-{look.border}" class:contain={look.fit === 'contain'} disabled={app.editing}
    aria-label={t('frame.start')} onclick={openFrame}>
    <span class="mat">
      {#each layers as src, i (i)}
        {#if src}<img {src} alt="" class:on={front === i} draggable="false" />{/if}
      {/each}
    </span>
  </button>
{/if}

<style>
  .pw {
    width: 100%;
    height: 100%;
    display: block;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .pw:disabled {
    cursor: default;
    opacity: 1;
  }
  .mat {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--pf-void);
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 1.2s ease;
  }
  .contain img {
    object-fit: contain;
  }
  img.on {
    opacity: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    img {
      transition: none;
    }
  }
  /* Looks like a physical frame (tokens in tokens.css; gradients and shadows only, no filters). */
  .b-none .mat {
    border-radius: var(--r-md);
  }
  .b-thin .mat {
    border-radius: var(--r-sm);
    box-shadow: 0 0 0 0.12rem var(--rule), var(--shadow-sm);
  }
  .b-white {
    padding: 1rem;
    border-radius: 0.3rem;
    background: var(--pf-mat);
    box-shadow: inset 0 0 0 0.5rem var(--pf-edge), var(--shadow-sm);
  }
  .b-black {
    padding: 0.9rem;
    border-radius: 0.3rem;
    background: linear-gradient(145deg, var(--pf-black-hi), var(--pf-black));
    box-shadow: var(--shadow-sm);
  }
  .b-wood {
    padding: 1.1rem;
    border-radius: 0.3rem;
    background:
      repeating-linear-gradient(100deg, transparent 0 0.6rem, var(--pf-wood-grain) 0.6rem 0.75rem),
      linear-gradient(145deg, var(--pf-wood-hi), var(--pf-wood) 55%, var(--pf-wood-lo));
    box-shadow: inset 0 0 0 0.12rem var(--pf-wood-lo), var(--shadow-sm);
  }
  /* The photo sits a little below the mat / frame: an inner shadow over its edges. */
  .b-white .mat::after,
  .b-black .mat::after,
  .b-wood .mat::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    box-shadow: inset 0 0.2rem 0.5rem var(--pf-bevel);
  }
</style>
