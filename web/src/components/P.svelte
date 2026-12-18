<script lang="ts">
  // One Material Design icon path (@mdi/js, Apache-2.0) as inline SVG.
  let { d, size = '2rem' }: { d: string; size?: string } = $props();
</script>

<svg viewBox="0 0 24 24" style:width={size} style:height={size} aria-hidden="true"><path {d} fill="currentColor" /></svg>
