<script lang="ts">
  // Active alerts above the widgets. Severity is shown by icon + label + treatment, never colour alone.
  import P from './P.svelte';
  import { mdiAlertOctagonOutline, mdiAlertOutline, mdiInformationOutline } from '@mdi/js';
  import { mdiHistory } from '@mdi/js';
  import { dismissAlert, ins } from '../lib/insights.svelte';
  import { formatTime, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';

  const ICON = { info: mdiInformationOutline, warning: mdiAlertOutline, critical: mdiAlertOctagonOutline } as const;
  const shown = $derived(ins.alerts.slice(0, 3));

  // With nothing active, phones show only a small history button here (the wall has it next to the tools).
  let { onhistory = null }: { onhistory?: (() => void) | null } = $props();
</script>

{#if !shown.length && ins.closed.length && onhistory && !app.arranging}
  <button type="button" class="past" onclick={onhistory} aria-label={t('alerts.recent', { n: ins.closed.length })}>
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={mdiHistory} fill="currentColor" /></svg>
  </button>
{/if}

{#if shown.length}
  <ul class="alerts" aria-live="polite">
    {#each shown as a (a.id)}
      <!-- The live role sits on the text (a list item must stay a list item for screen readers: axe "list"). -->
      <li class="alert {a.severity}">
        <span class="icon" aria-hidden="true"><P d={ICON[a.severity]} size="1.6em" /></span>
        <span class="text" role={a.severity === 'critical' ? 'alert' : 'status'}>
          <small>{t(`alerts.severity.${a.severity}`)} · {formatTime(a.since)}</small>
          {a.message}
        </span>
        <button type="button" class="ok" onclick={() => dismissAlert(a.id)}>{t('alerts.ok')}</button>
      </li>
    {/each}
    {#if ins.alerts.length > shown.length}<li class="more">+{ins.alerts.length - shown.length}</li>{/if}
  </ul>
{/if}

<style>
  .past {
    display: grid;
    place-items: center;
    width: var(--tap);
    height: var(--tap);
    margin-left: auto;
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink-soft);
  }
  .alerts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    gap: 0.8rem;
  }
  .alert {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.9rem;
    padding: 0.5rem 0.6rem 0.5rem 1rem;
    border-radius: var(--r-md);
    background: var(--paper);
    border-left: 0.5rem solid var(--accent);
  }
  .alert.warning {
    border-left-color: var(--pending);
  }
  .alert.critical {
    border-left-color: var(--danger);
    background: var(--danger);
    color: var(--paper);
  }
  .icon {
    font-size: var(--fs-lg);
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    font-size: var(--fs-sm);
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  small {
    font-size: var(--fs-xs);
    font-weight: 600;
    opacity: 0.8;
  }
  .ok {
    min-width: 5.6rem;
    min-height: var(--tap);
    border: 0.12rem solid currentColor;
    border-radius: var(--r-md);
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 800;
  }
  /* The narrow left column: the message matters more than the icon and a wide button. */
  @media (min-width: 768px) and (max-width: 1100px) and (orientation: landscape) {
    .alert {
      gap: 0.5rem;
      padding: 0.3rem 0.4rem 0.3rem 0.7rem;
    }
    .icon {
      display: none;
    }
    .ok {
      min-width: var(--tap);
    }
    .text {
      font-size: var(--fs-xs);
      line-height: 1.2;
    }
  }
  .more {
    align-self: center;
    font-weight: 800;
    color: var(--ink-soft);
  }
</style>
