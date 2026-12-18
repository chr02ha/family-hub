<script lang="ts">
  // Touch time picker: hour and minute steppers (minutes in 5s), shown in the family's hour cycle.
  // Used instead of <input type="time"> / datetime-local (native pickers ignore the family language). Value is HH:MM.
  import { clockLabel, t } from '../lib/i18n.svelte';
  import { stepTime } from '../lib/dates';

  let { value = $bindable(), label }: { value: string; label: string } = $props();
</script>

<div class="tp" role="group" aria-label={label}>
  <div class="col">
    <span class="cap" aria-hidden="true">{t('picker.hour')}</span>
    <button type="button" class="fh-btn step" aria-label={t('picker.hourPlus')} onclick={() => (value = stepTime(value, 60))}>+</button>
    <button type="button" class="fh-btn step" aria-label={t('picker.hourMinus')} onclick={() => (value = stepTime(value, -60))}>−</button>
  </div>
  <output class="clock" aria-live="polite">{clockLabel(value)}</output>
  <div class="col">
    <span class="cap" aria-hidden="true">{t('picker.minute')}</span>
    <button type="button" class="fh-btn step" aria-label={t('picker.minPlus')} onclick={() => (value = stepTime(value, 5))}>+</button>
    <button type="button" class="fh-btn step" aria-label={t('picker.minMinus')} onclick={() => (value = stepTime(value, -5))}>−</button>
  </div>
</div>

<style>
  .tp {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .cap {
    text-align: center;
    font-size: var(--fs-xs);
    color: var(--ink-soft);
  }
  .step {
    width: var(--tap-md);
    font-size: var(--fs-lg);
    line-height: 1;
  }
  .clock {
    min-width: 9rem;
    text-align: center;
    font-family: var(--font-display);
    font-size: var(--fs-2xl);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>
