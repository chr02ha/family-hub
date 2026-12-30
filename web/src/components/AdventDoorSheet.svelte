<script lang="ts">
  // Editor of one advent door: text (1-200, one line; empty = the default "surprise of day X") and an icon from a fixed
  // festive set (the wall keyboard has no emoji). Opened by a door in edit mode or from Admin → Advent.
  // COMPLIANCE: free text typed by the family, stored locally (advent_doors). SECURITY: admin session; the server validates.
  import { TwoTap } from '../lib/confirm.svelte';
  import { ADVENT_ICONS, adv, saveDoor } from '../lib/advent.svelte';
  import { canType } from '../lib/keyboard.svelte';
  import { longDate, t } from '../lib/i18n.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { day, onclose, editOnly = true }: { day: number; onclose: () => void; editOnly?: boolean } = $props();
  // svelte-ignore state_referenced_locally
  const door = adv.data?.doors.find((d) => d.day === day) ?? null;
  let text = $state(door?.text ?? '');
  let icon = $state<string | null>(door?.icon ?? null);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const key = $derived(adv.data ? `${adv.data.year}-${pad(adv.data.month)}-${pad(day)}` : '');

  async function save(): Promise<void> {
    if (await saveDoor(day, text.trim().replace(/\s+/g, ' ') || null, icon)) onclose();
  }
  // Back to the default text: asks first when there is something of the family's own to lose.
  const resetting = new TwoTap();
  async function reset(): Promise<void> {
    const custom = !!door?.text || !!door?.icon || !!text.trim() || icon !== null;
    if (custom && !resetting.confirm()) return;
    if (await saveDoor(day, null, null)) onclose();
  }
</script>

<SheetFrame label={t('advent.ariaEdit', { n: day })} {onclose} {editOnly}>
  <h2>{t('advent.door', { n: day })}</h2>
  {#if key}<p class="fh-note">{longDate(key)}</p>{/if}
  {#if canType()}
    <label class="fh-label" for="advent-text">{t('advent.text')}</label>
    <textarea id="advent-text" class="fh-input" rows="3" maxlength="200" bind:value={text} placeholder={t('advent.defaultText', { n: day })}></textarea>
  {:else}
    <p>{text || t('advent.defaultText', { n: day })}</p>
  {/if}
  <p class="fh-label">{t('advent.icon')}</p>
  <div class="icons" role="group" aria-label={t('advent.icon')}>
    <button type="button" class="pick" class:on={icon === null} aria-pressed={icon === null} onclick={() => (icon = null)}>{t('advent.noIcon')}</button>
    {#each ADVENT_ICONS as ic (ic)}
      <button type="button" class="pick" class:on={icon === ic} aria-pressed={icon === ic} onclick={() => (icon = ic)} aria-label={ic}>{ic}</button>
    {/each}
  </div>
  <div class="fh-row actions">
    <button type="button" class="fh-btn primary" onclick={save}>{t('plans.save')}</button>
    <button type="button" class="fh-btn" class:danger={resetting.is()} class:armed={resetting.is()} onclick={reset}>{resetting.is() ? t('familyAdmin.deleteConfirm') : t('advent.defaultBtn')}</button>
  </div>
</SheetFrame>

<style>
  .icons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
  }
  .pick {
    min-width: var(--tap);
    min-height: var(--tap);
    padding: 0 var(--sp-2);
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: var(--paper);
    color: var(--ink);
    font-size: var(--fs-md);
  }
  .pick.on {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 0.12rem var(--ink);
  }
  .actions {
    margin-top: 0.8rem;
    justify-content: space-between;
  }
</style>
