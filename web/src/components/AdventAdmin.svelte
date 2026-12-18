<script lang="ts">
  // Admin → Advent: the calendar's settings (the same rows as its widget sheet). Door texts are edited on the doors
  // themselves (edit mode), not here. Shown only while the module is on.
  import { t } from '../lib/i18n.svelte';
  import AdventFields from './AdventFields.svelte';
</script>

<details class="sec" open>
  <summary>{t('advent.settings')}</summary>
  <AdventFields />
</details>

<style>
  /* Same as Admin → General / Home: collapsible sections, one tappable summary row each. */
  .sec {
    border-top: 0.12rem solid var(--rule);
  }
  .sec:last-of-type {
    border-bottom: 0.12rem solid var(--rule);
  }
  .sec > summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--tap-lg);
    cursor: pointer;
    list-style: none;
    font-size: var(--fs-md);
    font-weight: 700;
  }
  .sec > summary::-webkit-details-marker {
    display: none;
  }
  .sec > summary::after {
    content: '+';
    font-size: var(--fs-lg);
    font-weight: 400;
    color: var(--ink-soft);
  }
  .sec[open] > summary::after {
    content: '–';
  }
  .sec[open] {
    padding-bottom: 0.6rem;
  }
</style>
