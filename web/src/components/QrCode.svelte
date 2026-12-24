<script lang="ts">
  import { qrMatrix } from '../lib/qr';

  let { text, label }: { text: string; label: string } = $props();
  const matrix = $derived(qrMatrix(text));
  const size = $derived((matrix?.length ?? 0) + 8); // 4 quiet modules on each side
  const path = $derived(
    (matrix ?? []).flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join(''),
  );
</script>

<!-- Always black on white, in every palette: cameras need the contrast. -->
{#if matrix}
  <svg viewBox="0 0 {size} {size}" role="img" aria-label={label} shape-rendering="crispEdges">
    <rect width={size} height={size} fill="#fff" />
    <path d={path} fill="#000" />
  </svg>
{/if}

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
    border-radius: var(--r-sm);
  }
</style>
