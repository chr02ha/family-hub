<script lang="ts">
  // One camera of the NVR view. Default: a small picture (HA scales it: `?w=`) fetched again only once the last one
  // arrived, then after `every` ms: a big picture can take over a second, and asking on a fixed timer would cancel each
  // one before it arrived (blank tiles). `live` (the HD button): MJPEG at full size; after two failed tries it falls back to
  // pictures (e.g. 429 too many streams) and says so.
  // COMPLIANCE: pictures only in memory while shown.
  import { onDestroy } from 'svelte';
  import { t } from '../lib/i18n.svelte';

  let { id, name, width, live, every = 1000, onplaying }: { id: string; name: string; width: 320 | 640 | 1280 | null; live: boolean; every?: number; onplaying?: (on: boolean) => void } = $props();

  let shown = $state(''); // the picture on screen (a finished one, never a half-loaded request)
  // Its blob URL lives across size changes: the old picture stays until the new size arrived.
  let current = '';
  onDestroy(() => {
    if (current) URL.revokeObjectURL(current);
  });
  let liveFails = $state(0);
  let retry = $state(0);
  const useLive = $derived(live && liveFails < 2);

  $effect(() => {
    if (useLive) return;
    const w = width; // re-run when the size changes
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const next = async (): Promise<void> => {
      try {
        // The answer is no-store (camera pictures are never cached), so it is fetched once and shown as a blob URL.
        const r = await fetch(`./api/camera/${id}/snapshot${w ? `?w=${w}` : ''}`, { signal: ctrl.signal });
        if (!r.ok) throw new Error(String(r.status));
        const url = URL.createObjectURL(await r.blob());
        if (current) URL.revokeObjectURL(current);
        current = url;
        shown = url;
        timer = setTimeout(() => void next(), every);
      } catch {
        if (!ctrl.signal.aborted) timer = setTimeout(() => void next(), 3000); // keep the last picture, try again later
      }
    };
    void next();
    return () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  });

  let gen = $state(0);
  $effect(() => {
    if (!useLive) return;
    const renew = setInterval(() => (gen += 1), 9 * 60_000); // the backend ends a stream after 10 minutes
    return () => clearInterval(renew);
  });
  const streamSrc = $derived(`./api/camera/${id}/stream?k=${gen}.${retry}`);
  function streamFailed(): void {
    liveFails += 1;
    if (liveFails < 2) setTimeout(() => (retry += 1), 3000);
  }
  // A stream can connect and never send a frame: no error event then, only a black tile. No picture in time = give up.
  const FIRST_FRAME_MS = 10_000;
  let img = $state<HTMLImageElement>();
  let started = $state(false);
  $effect(() => {
    void streamSrc;
    if (!useLive) {
      started = false;
      return;
    }
    const since = Date.now();
    const poll = setInterval(() => {
      if (img?.naturalWidth) started = true;
      else if (Date.now() - since >= FIRST_FRAME_MS) liveFails = 2;
      else return;
      clearInterval(poll);
    }, 250);
    return () => clearInterval(poll);
  });
  $effect(() => {
    onplaying?.(useLive && started);
    return () => onplaying?.(false);
  });
  /** Removing the src makes the browser close the stream at once (not when the element is collected). */
  const closeOnDestroy = (node: HTMLImageElement): { destroy: () => void } => ({ destroy: () => node.removeAttribute('src') });
</script>

{#if useLive}
  <img bind:this={img} src={streamSrc} alt={t('camera.alt', { name })} onerror={streamFailed} use:closeOnDestroy />
  {#if !started}<span class="wait">{t('plans.loading')}</span>{/if}
{:else if shown}
  <img src={shown} alt={t('camera.alt', { name })} />
{:else}
  <span class="wait">{t('plans.loading')}</span>
{/if}
{#if live && liveFails >= 2}<span class="nolive">{t('nvr.noLive')}</span>{/if}

<style>
  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .wait {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: var(--fs-sm);
    color: color-mix(in srgb, var(--on-hero) 70%, transparent);
  }
  .nolive {
    position: absolute;
    top: var(--sp-2);
    right: var(--sp-2);
    padding: 0.2rem var(--sp-2);
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--hero) 70%, transparent);
    font-size: var(--fs-xs);
  }
</style>
