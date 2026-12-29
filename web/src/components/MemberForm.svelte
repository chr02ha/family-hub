<script lang="ts">
  import { TwoTap } from '../lib/confirm.svelte';
  import { canType as keyboardAvailable } from '../lib/keyboard.svelte';
  import { untrack } from 'svelte';
  // COMPLIANCE: first name or nickname only; age only for children (3-18), used to pick a simpler UI.
  import { api } from '../lib/api';
  import { AVATARS, COLORS, type Member } from '../lib/family-admin';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import Select from './Select.svelte';

  let { member, ondone }: { member: Member | null; ondone: () => void } = $props();
  // The form edits a snapshot; later prop changes must not overwrite what the parent is typing.
  const init = untrack(() => member);
  let name = $state(init?.name ?? '');
  let role = $state<Member['role']>(init?.role ?? 'child');
  let age = $state(init?.age ?? 8);
  let color = $state(init?.color ?? 'c1');
  let avatar = $state(init?.avatar ?? AVATARS[0]!);
  let uiMode = $state<Member['ui_mode']>(init?.ui_mode ?? 'auto');
  let error = $state('');
  const armed = new TwoTap();
  const canType = $derived(keyboardAvailable());

  async function save(): Promise<void> {
    error = '';
    const body = { name: name.trim(), role, age: role === 'child' ? age : null, color, avatar, ui_mode: uiMode };
    try {
      if (init) await api(`/admin/members/${init.id}`, { method: 'PATCH', body });
      else await api('/admin/members', { method: 'POST', body });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }

  async function remove(): Promise<void> {
    if (!init) return;
    if (!armed.confirm()) return;
    try {
      await api(`/admin/members/${init.id}`, { method: 'DELETE', body: {} });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
</script>

<!-- Compact rows: label left, one control right. -->
<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.name')}{#if canType}<small>{t('familyAdmin.nameHint')}</small>{/if}</span>
  {#if canType}
    <input class="fh-input" maxlength="24" bind:value={name} autocomplete="off" aria-label={t('familyAdmin.name')} />
  {:else}
    <span class="fh-note">{init ? init.name : t('familyAdmin.needIngress')}</span>
  {/if}
</div>

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.role')}</span>
  <div class="fh-seg">
    <button type="button" class:on={role === 'child'} aria-pressed={role === 'child'} onclick={() => (role = 'child')}>{t('familyAdmin.child')}</button>
    <button type="button" class:on={role === 'parent'} aria-pressed={role === 'parent'} onclick={() => (role = 'parent')}>{t('familyAdmin.parent')}</button>
  </div>
</div>

{#if role === 'child'}
  <div class="fh-srow">
    <span class="fh-lbl">{t('familyAdmin.age')}</span>
    <div class="fh-stepper">
      <button type="button" class="fh-btn" onclick={() => (age = Math.max(3, age - 1))} aria-label={t('familyAdmin.less')}>−</button>
      <output>{age}</output>
      <button type="button" class="fh-btn" onclick={() => (age = Math.min(18, age + 1))} aria-label={t('familyAdmin.more')}>+</button>
    </div>
  </div>
  <div class="fh-srow">
    <span class="fh-lbl">{t('familyAdmin.uiMode')}</span>
    <Select label={t('familyAdmin.uiMode')} value={uiMode} onchange={(v) => (uiMode = v as Member['ui_mode'])}
      options={(['auto', 'simple', 'standard'] as const).map((m) => ({ value: m, label: t(`familyAdmin.ui.${m}`) }))} />
  </div>
{/if}

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.color')}</span>
  <div class="fh-picks">
    {#each COLORS as c}
      <button type="button" class="fh-swatch" class:on={color === c} style:background="var(--m-{c})" onclick={() => (color = c)} aria-label={t('familyAdmin.colorN', { n: c.slice(1) })} aria-pressed={color === c}></button>
    {/each}
  </div>
</div>

<div class="fh-srow stack">
  <span class="fh-lbl">{t('familyAdmin.avatar')}</span>
  <div class="fh-picks">
    {#each AVATARS as a}
      <button type="button" class="fh-btn fh-emoji" class:on={avatar === a} onclick={() => (avatar = a)} aria-pressed={avatar === a}>{a}</button>
    {/each}
  </div>
</div>

{#if error}<p class="fh-err" role="alert">{error}</p>{/if}
<div class="fh-row actions">
  <button type="button" class="fh-btn primary" disabled={!name.trim()} onclick={save}>{t('familyAdmin.save')}</button>
  <button type="button" class="fh-btn" onclick={ondone}>{t('familyAdmin.cancel')}</button>
  {#if init}
    {#if app.full}<button type="button" class="fh-btn danger" class:armed={armed.is()} onclick={remove}>{armed.is() ? t('familyAdmin.deleteMemberConfirm') : t('familyAdmin.delete')}</button>{/if}
  {/if}
</div>

<style>
  .actions {
    margin-top: 1.6rem;
  }
</style>
