<script lang="ts">
  // One chore for one member: 1 tap = done. Tapping a done chore asks once more before undoing
  // (no long-press, no hover). Pending approval shows an hourglass and opens the parent sheet.
  import { fam, tick, untick, type BoardChore } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';

  let { chore, memberId, simple = false, onpending }: { chore: BoardChore; memberId: number; simple?: boolean; onpending: () => void } = $props();

  const status = $derived(chore.slots.find((s) => s.member_id === memberId)?.status ?? 'todo');
  const key = $derived(`${chore.id}:${memberId}`);
  let confirmUndo = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function press(): void {
    if (status === 'todo') {
      void tick(chore, memberId);
    } else if (status === 'pending_approval') {
      onpending();
    } else if (!confirmUndo) {
      confirmUndo = true;
      clearTimeout(timer);
      timer = setTimeout(() => (confirmUndo = false), 3000);
    } else {
      confirmUndo = false;
      void untick(chore, memberId);
    }
  }

  // WCAG 2.5.3: the spoken name starts with the words on the button ("Make the bed +2"), so voice control
  // and screen readers match what is seen.
  const label = $derived(
    confirmUndo ? t('family.undoConfirm')
    : status === 'done' ? t('family.doneLabel', { chore: chore.title })
    : status === 'pending_approval' ? t('family.pendingLabel', { chore: chore.title })
    : t('family.todoLabel', { chore: `${chore.title} +${chore.points}` }),
  );
</script>

<button
  type="button"
  class="chore"
  class:simple
  class:done={status === 'done'}
  class:pending={status === 'pending_approval'}
  class:pop={fam.justDone === key && status === 'done'}
  onclick={press}
  aria-label={label}
  aria-pressed={status !== 'todo'}
>
  <span class="icon" aria-hidden="true">{chore.icon}</span>
  {#if confirmUndo}
    <span class="title">{t('family.undoConfirm')}</span>
  {:else}
    <span class="title">{chore.title}</span>
  {/if}
  <span class="mark" aria-hidden="true">
    {#if status === 'done'}✓{:else if status === 'pending_approval'}⏳{:else}+{chore.points}{/if}
  </span>
</button>

<style>
  .chore {
    width: 100%;
    display: grid;
    grid-template-columns: 3.4rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.8rem;
    min-height: var(--tap-md);
    padding: 0.4rem 1rem 0.4rem 0.6rem;
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-md);
    background: var(--paper);
    color: var(--ink);
    text-align: left;
    font: inherit;
  }
  .icon {
    font-size: var(--fs-lg);
    line-height: 1;
    text-align: center;
  }
  /* Up to three lines: narrow columns cut titles after a few letters otherwise. The full title is in aria-label. */
  .title {
    font-size: var(--fs-sm);
    font-weight: 600;
    line-height: 1.15;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow-wrap: anywhere;
  }
  .mark {
    min-width: 2.6rem;
    font-family: var(--font-display);
    font-weight: 700;
    font-size: var(--fs-md);
    text-align: right;
    color: var(--ink-soft);
  }
  .done {
    border-color: var(--mc, var(--ok));
    background: color-mix(in srgb, var(--mc, var(--ok)) 14%, var(--paper));
  }
  .done .mark {
    color: var(--mc, var(--ok));
  }
  .done .title {
    text-decoration: line-through;
    text-decoration-thickness: 0.1rem;
    color: var(--ink-soft);
  }
  .pending {
    border-style: dashed;
    border-color: var(--pending);
  }
  .pending .mark {
    color: var(--pending);
  }
  /* Simple UI (younger children): icon first, big target. The title keeps the normal size (parents read it, and
     columns side by side must not look like two different fonts). */
  .simple {
    grid-template-columns: 4.4rem minmax(0, 1fr) auto;
    min-height: 5.6rem;
  }
  .simple .icon {
    font-size: var(--fs-xl);
  }
  .pop {
    animation: pop 600ms ease-out;
  }
  @keyframes pop {
    0% { transform: scale(1); }
    35% { transform: scale(1.04); }
    100% { transform: scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .pop {
      animation: none;
    }
  }
</style>
