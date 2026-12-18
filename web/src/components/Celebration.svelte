<script lang="ts">
  import { fam } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';

  const c = $derived(fam.celebration);
  const who = $derived(c ? fam.board?.members.find((m) => m.id === c.member_id) : undefined);
</script>

{#if c}
  <button type="button" class="cele" onclick={() => (fam.celebration = null)} aria-live="polite">
    <span class="icon" aria-hidden="true">{c.icon}</span>
    <span class="text">{c.redeemed ? t('family.redeemed', { name: who?.name ?? '', reward: c.title }) : t('family.reached', { name: who?.name ?? '', reward: c.title })}</span>
  </button>
{/if}

<style>
  .cele {
    position: fixed;
    inset: 0;
    z-index: var(--z-toast);
    margin: auto;
    width: fit-content;
    height: fit-content;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 3rem 4rem;
    border: 0;
    border-radius: var(--r-lg);
    background: var(--hero);
    color: var(--on-hero);
    box-shadow: var(--shadow);
    font: inherit;
    animation: in 400ms ease-out;
  }
  .icon {
    font-size: 7rem;
    line-height: 1;
  }
  .text {
    max-width: 40rem;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: var(--fs-xl);
    text-align: center;
  }
  @keyframes in {
    from { transform: scale(0.85); opacity: 0; }
    to { transform: none; opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    .cele {
      animation: none;
    }
  }
</style>
