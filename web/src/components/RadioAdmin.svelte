<script lang="ts">
  // Admin → General → Home Assistant: the radio buttons of the media sheets. The server validates each
  // entry (name 1-40, plain http(s) URL without credentials, max 12) and plays it only through media_player.play_media.
  import { TwoTap } from '../lib/confirm.svelte';
  import { mdiTrashCanOutline } from '@mdi/js';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { canType } from '../lib/keyboard.svelte';
  import { app, type Settings } from '../lib/store.svelte';
  import P from './P.svelte';

  let name = $state('');
  let url = $state('');
  let err = $state('');
  const armed = new TwoTap();

  async function put(list: Settings['radio_presets']): Promise<boolean> {
    err = '';
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: { radio_presets: list } });
      err = '';
      return true;
    } catch {
      err = t('admin.radioInvalid');
      return false;
    }
  }
  async function add(): Promise<void> {
    if (!name.trim() || !url.trim()) return;
    if (await put([...app.settings.radio_presets, { name: name.trim(), url: url.trim() }])) name = url = '';
  }
  async function remove(i: number): Promise<void> {
    if (!armed.confirm(i)) return;
    await put(app.settings.radio_presets.filter((_, j) => j !== i));
  }
</script>

<div class="radio">
  <p class="fh-label">{t('admin.radio')}<small class="help">{t('admin.radioHint')}</small></p>
  <ul class="fh-list">
    {#each app.settings.radio_presets as r, i (i)}
      <li class="fh-item">
        <span class="nm"><b>{r.name}</b><small>{r.url}</small></span>
        <button type="button" class="fh-round" class:armed={armed.is(i)} onclick={() => remove(i)} aria-label={`${armed.is(i) ? `${t('edit.sure')} ` : ''}${t('admin.radioRemove', { name: r.name })}`}>
          {#if armed.is(i)}{t('edit.sure')}{:else}<P d={mdiTrashCanOutline} size="1.8rem" />{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if canType() && app.settings.radio_presets.length < 12}
    <div class="add">
      <input class="fh-input" bind:value={name} maxlength="40" placeholder={t('admin.radioName')} aria-label={t('admin.radioName')} />
      <input class="fh-input" type="url" bind:value={url} maxlength="300" placeholder={t('admin.radioUrl')} aria-label={t('admin.radioUrl')} />
      <button type="button" class="fh-btn primary" onclick={add} disabled={!name.trim() || !url.trim()}>{t('admin.radioAdd')}</button>
    </div>
  {/if}
  {#if err}<p class="fh-err" role="alert">{err}</p>{/if}
</div>

<style>
  .radio {
    padding: 1rem 0;
  }
  .fh-label small {
    display: block;
    font-weight: 400;
    color: var(--ink-soft);
  }
  .nm {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .nm small {
    color: var(--ink-soft);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .add {
    display: grid;
    grid-template-columns: 1fr 2fr auto;
    gap: 0.8rem;
    margin-top: 0.8rem;
  }
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .add {
      grid-template-columns: 1fr;
    }
  }
</style>
