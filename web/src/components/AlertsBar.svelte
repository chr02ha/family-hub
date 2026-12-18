<script lang="ts">
  // Active alerts above the widgets. Severity is shown by icon + label + treatment, never colour alone.
  import { dismissAlert, ins } from '../lib/insights.svelte';
  import { formatDateTimeShort, formatTime, t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import SheetFrame from './SheetFrame.svelte';

  const ICON = { info: 'ℹ️', warning: '⚠️', critical: '🛑' } as const;
  const shown = $derived(ins.alerts.slice(0, 3));

  // With nothing active, the empty area opens the last 10 closed alerts (server memory, since the start).
  // The list lives in the store (loaded with the alerts and again when one ends).
  const closed = $derived(ins.closed);
  let open = $state(false);
</script>

{#if open}
  <SheetFrame label={t('alerts.history')} onclose={() => (open = false)} editOnly={false}>
    <h2>{t('alerts.history')}</h2>
    <ul class="hist">
      {#each closed as a, i (i)}
        <li class={a.severity}>
          <span class="icon" aria-hidden="true">{ICON[a.severity]}</span>
          <span class="text">
            <b>{a.message}</b>
            <small>{t(`alerts.severity.${a.severity}`)} · {formatDateTimeShort(a.since)} → {formatTime(a.ended)} · {t(a.how === 'ok' ? 'alerts.closedOk' : 'alerts.closedAuto')}</small>
          </span>
        </li>
      {/each}
    </ul>
  </SheetFrame>
{/if}
{#if !shown.length && closed.length && !app.arranging}
  <button type="button" class="past" onclick={() => (open = true)}>🕘 {t('alerts.recent', { n: closed.length })}</button>
{/if}

{#if shown.length}
  <ul class="alerts" aria-live="polite">
    {#each shown as a (a.id)}
      <!-- The live role sits on the text (a list item must stay a list item for screen readers: axe "list"). -->
      <li class="alert {a.severity}">
        <span class="icon" aria-hidden="true">{ICON[a.severity]}</span>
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
    width: 100%;
    height: 100%;
    min-height: var(--tap-md);
    border: 0.12rem dashed var(--rule);
    border-radius: var(--r-md);
    background: transparent;
    color: var(--ink-soft);
    font: inherit;
    font-size: var(--fs-sm);
  }
  .hist {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hist li {
    display: flex;
    gap: 0.9rem;
    align-items: center;
    padding: 0.7rem 0;
    border-bottom: 0.1rem solid var(--rule);
  }
  .hist .text {
    display: grid;
    gap: 0.2rem;
    font-size: var(--fs-md);
  }
  .hist small {
    color: var(--ink-soft);
    font-size: var(--fs-sm);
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
  .more {
    align-self: center;
    font-weight: 800;
    color: var(--ink-soft);
  }
</style>
