<script lang="ts">
  // Edit mode: one device widget: name (empty = from its content), look (tiles / icons), delete (two taps, removes its items).
  // SECURITY: admin session; validated by the server (groups.ts).
  import { TwoTap } from '../lib/confirm.svelte';
  import type { DeviceGroup } from '../lib/dashboard.svelte';
  import { deleteGroup, groupTitle, updateGroup } from '../lib/groups.svelte';
  import { canType } from '../lib/keyboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import SheetFrame from './SheetFrame.svelte';
  import { app } from '../lib/store.svelte';
  import { blockOf } from '../lib/groups.svelte';
  import { setWidget } from '../lib/widgets.svelte';

  let { group, onclose }: { group: DeviceGroup; onclose: () => void } = $props();
  // svelte-ignore state_referenced_locally
  let name = $state(group.name ?? '');
  // svelte-ignore state_referenced_locally
  let style = $state(group.style);
  const sure = new TwoTap();

  async function save(): Promise<void> {
    if (await updateGroup(group.id, { name: name.trim() || null, style })) onclose();
  }
  async function remove(): Promise<void> {
    if (!sure.confirm()) return;
    if (await deleteGroup(group.id)) onclose();
  }
  // The same "hide" as every other widget sheet: off this page only, the items stay.
  async function hide(): Promise<void> {
    onclose();
    await setWidget(app.page, blockOf(group), false);
  }
</script>

<SheetFrame label={t('groups.edit')} {onclose}>
  <h2>{groupTitle(group)}</h2>
  {#if canType()}
    <label class="fh-label" for="group-name">{t('groups.name')}</label>
    <input id="group-name" class="fh-input" type="text" maxlength="40" bind:value={name} placeholder={t('groups.namePlaceholder')} />
  {/if}
  <p class="fh-label">{t('groups.style')}</p>
  <div class="fh-row" role="radiogroup" aria-label={t('groups.style')}>
    <button type="button" class="fh-btn" class:on={style === 'tiles'} role="radio" aria-checked={style === 'tiles'} onclick={() => (style = 'tiles')}>{t('groups.styleTiles')}</button>
    <button type="button" class="fh-btn" class:on={style === 'icons'} role="radio" aria-checked={style === 'icons'} onclick={() => (style = 'icons')}>{t('groups.styleIcons')}</button>
  </div>
  <div class="fh-row actions">
    <button type="button" class="fh-btn primary" onclick={save}>{t('plans.save')}</button>
    <button type="button" class="fh-btn danger" class:armed={sure.is()} onclick={remove}>{sure.is() ? t('groups.deleteSure') : t('groups.delete')}</button>
  </div>
  <div class="fh-row hide">
    <button type="button" class="fh-btn" onclick={hide}>{t('wsheet.hide')}</button>
  </div>
  <p class="fh-note">{t('wsheet.hideHint')}</p>
</SheetFrame>

<style>
  .actions {
    margin-top: 1.4rem;
    justify-content: space-between;
  }
  .hide {
    margin-top: 1.6rem;
    padding-top: 1.2rem;
    border-top: 0.1rem solid var(--rule);
  }
</style>
