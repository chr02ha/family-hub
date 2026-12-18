<script lang="ts">
  // Thought of the day: one encouraging thought per day, under the weather. The texts are an HA To-do list
  // (filled once with a fixed list, editable in the HA app); the server picks today's item.
  // "Another" shows the next one (today only, on this screen); the heart keeps a favourite on this screen.
  // COMPLIANCE: favourites are the thought texts only (no personal data), kept in this browser's localStorage.
  import { ag } from '../lib/agenda.svelte';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { dayOf } from '../lib/night';
  import { app } from '../lib/store.svelte';
  import { mdiHeart, mdiHeartOutline, mdiRefresh } from '@mdi/js';
  import SheetFrame from './SheetFrame.svelte';

  const SKIP = 'fh-quote-skip';
  const FAVS = 'fh-quote-favs';
  const read = <T,>(k: string, d: T): T => {
    try {
      return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d;
    } catch {
      return d;
    }
  };
  const today = $derived(dayOf(app.now));
  let skip = $state(read<{ day: string; n: number }>(SKIP, { day: '', n: 0 }));
  let other = $state<string | null>(null);
  let favs = $state<string[]>(read<string[]>(FAVS, []));
  let listing = $state(false);
  const n = $derived(skip.day === today ? skip.n : 0);
  const text = $derived(n > 0 && other ? other : ag.quote);
  const fav = $derived(!!text && favs.includes(text));

  $effect(() => {
    if (n === 0) return;
    api<{ text: string | null }>(`/quote?skip=${n % 100}`).then((r) => (other = r.text)).catch(() => {});
  });
  // The caption is one compact row (so the buttons do not cut the text in a small block) and the text shrinks
  // (down to 1.1rem) until it fits its block.
  function fit(node: HTMLElement, _text: string | null) {
    const run = (): void => {
      let size = 1.9;
      node.style.fontSize = `${size}rem`;
      while (node.scrollHeight > node.clientHeight + 1 && size > 1.1) {
        size = Math.round((size - 0.1) * 10) / 10;
        node.style.fontSize = `${size}rem`;
      }
    };
    const ro = new ResizeObserver(run);
    ro.observe(node);
    run();
    return { update: run, destroy: () => ro.disconnect() };
  }
  function another(): void {
    skip = { day: today, n: (n + 1) % 60 };
    localStorage.setItem(SKIP, JSON.stringify(skip));
  }
  function toggleFav(): void {
    if (!text) return;
    favs = fav ? favs.filter((x) => x !== text) : [text, ...favs].slice(0, 50);
    localStorage.setItem(FAVS, JSON.stringify(favs));
  }
</script>

{#if text}
  <figure class="quote">
    <figcaption>
      <span>{t('quote.title')}</span>
      {#if !app.arranging}
        <span class="acts">
          {#if favs.length}<button type="button" class="mini count" onclick={() => (listing = true)} aria-label={t('quote.favourites', { n: favs.length })}>♥ {favs.length}</button>{/if}
          <button type="button" class="mini" class:on={fav} aria-pressed={fav} onclick={toggleFav} aria-label={fav ? t('quote.unfav') : t('quote.fav')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={fav ? mdiHeart : mdiHeartOutline} /></svg>
          </button>
          <button type="button" class="mini" onclick={another} aria-label={t('quote.another')} title={t('quote.another')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={mdiRefresh} /></svg>
          </button>
        </span>
      {/if}
    </figcaption>
    <blockquote use:fit={text}>{text}</blockquote>
  </figure>
{/if}
{#if listing}
  <SheetFrame label={t('quote.favTitle')} onclose={() => (listing = false)} editOnly={false}>
    <h2>{t('quote.favTitle')}</h2>
    <ul class="favs">
      {#each favs as f (f)}
        <li>
          <q>{f}</q>
          <button type="button" class="fh-btn" onclick={() => { favs = favs.filter((x) => x !== f); localStorage.setItem(FAVS, JSON.stringify(favs)); }}
            aria-label={t('quote.unfavItem', { text: f.slice(0, 40) })}>✕</button>
        </li>
      {/each}
    </ul>
  </SheetFrame>
{/if}

<style>
  .quote {
    height: 100%;
    min-height: 100%;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    margin: 0;
    padding: 1.2rem 1.6rem 1.2rem;
    border-radius: var(--r-md);
    background: var(--paper);
  }
  figcaption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    min-height: var(--tap-sm);
    margin: -0.6rem -0.8rem 0 0;
    font-weight: 700;
    font-size: var(--fs-xs);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }
  .acts {
    display: flex;
    gap: 0.2rem;
  }
  /* 2.8rem = 44.8 px on the wall: still a full touch target in a compact row. */
  .mini {
    min-width: max(2.8rem, 44px);
    height: max(2.8rem, 44px);
    display: grid;
    place-items: center;
    padding: 0 0.4rem;
    border: 0;
    border-radius: var(--r-lg);
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    letter-spacing: 0;
  }
  .mini svg {
    width: 1.9rem;
    height: 1.9rem;
    fill: currentColor;
  }
  .mini.on {
    color: var(--danger);
  }
  blockquote {
    min-height: 0;
    overflow: hidden;
    margin: 0.1rem 0 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-lg);
    line-height: 1.18;
    color: var(--ink);
  }
  .favs {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .favs li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.6rem 0;
    border-bottom: 0.1rem solid var(--rule);
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-lg);
  }
</style>
