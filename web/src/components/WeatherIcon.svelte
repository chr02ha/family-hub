<script lang="ts">
  let { cond = '' }: { cond?: string } = $props();
  const kind = $derived(
    cond === 'sunny' ? 'sun'
    : cond === 'clear-night' ? 'moon'
    : ['rainy', 'pouring', 'lightning-rainy', 'lightning', 'hail'].includes(cond) ? 'rain'
    : ['snowy', 'snowy-rainy'].includes(cond) ? 'snow'
    : 'cloud',
  );
</script>

<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
  {#if kind === 'sun'}
    <circle cx="32" cy="32" r="10" />
    <path d="M32 8v8M32 48v8M8 32h8M48 32h8M15 15l6 6M43 43l6 6M49 15l-6 6M21 43l-6 6" />
  {:else if kind === 'moon'}
    <path d="M40 10a22 22 0 1 0 14 34A18 18 0 0 1 40 10z" />
  {:else}
    <path d="M18 42a10 10 0 0 1 2-19.8A14 14 0 0 1 47 26a8 8 0 0 1-1 16z" />
    {#if kind === 'rain'}
      <path d="M22 50l-3 7M32 50l-3 7M42 50l-3 7" />
    {:else if kind === 'snow'}
      <path d="M22 52h.01M32 55h.01M42 52h.01" stroke-width="5" />
    {/if}
  {/if}
</svg>
