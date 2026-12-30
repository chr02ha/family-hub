<script lang="ts">
  // The last closed alerts (server memory, since the start), opened from the small history button.
  import P from './P.svelte';
  import { mdiAlertOctagonOutline, mdiAlertOutline, mdiInformationOutline } from '@mdi/js';
  import { formatDateTimeShort, formatTime, t } from '../lib/i18n.svelte';
  import { ins } from '../lib/insights.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const ICON = { info: mdiInformationOutline, warning: mdiAlertOutline, critical: mdiAlertOctagonOutline } as const;
</script>

<SheetFrame label={t('alerts.history')} {onclose} editOnly={false}>
  <h2>{t('alerts.history')}</h2>
  <ul class="hist">
    {#each ins.closed as a, i (i)}
      <li class={a.severity}>
        <span class="icon" aria-hidden="true"><P d={ICON[a.severity]} size="1.6em" /></span>
        <span class="text">
          <b>{a.message}</b>
          <small>{t(`alerts.severity.${a.severity}`)} · {formatDateTimeShort(a.since)} → {formatTime(a.ended)} · {t(a.how === 'ok' ? 'alerts.closedOk' : 'alerts.closedAuto')}</small>
        </span>
      </li>
    {/each}
  </ul>
</SheetFrame>

<style>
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
  .icon {
    font-size: var(--fs-lg);
  }
  .text {
    display: grid;
    gap: 0.2rem;
    font-size: var(--fs-md);
  }
  small {
    color: var(--ink-soft);
    font-size: var(--fs-sm);
  }
</style>
