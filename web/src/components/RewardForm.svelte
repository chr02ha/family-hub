<script lang="ts">
  import { TwoTap } from '../lib/confirm.svelte';
  import { canType as keyboardAvailable } from '../lib/keyboard.svelte';
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import { REWARD_ICONS, type Member, type Reward } from '../lib/family-admin';
  import { t } from '../lib/i18n.svelte';
  import Select from './Select.svelte';

  let { reward, members, ondone }: { reward: Reward | null; members: Member[]; ondone: () => void } = $props();
  // The form edits a snapshot; later prop changes must not overwrite what the parent is typing.
  const init = untrack(() => reward);
  let memberId = $state(init?.member_id ?? untrack(() => members[0]?.id) ?? 0);
  let title = $state(init?.title ?? '');
  let icon = $state(init?.icon ?? REWARD_ICONS[0]!);
  let cost = $state(init?.cost ?? 50);
  let recurring = $state(init?.recurring ?? false);
  let action = $state<Reward['action']>(init?.action ?? 'celebrate');
  let scene = $state<string | null>(init?.scene_entity ?? null);
  let active = $state(init?.active ?? true);
  let scenes = $state<Array<{ entity_id: string; name: string }>>([]);
  let error = $state('');
  const armed = new TwoTap();
  const canType = $derived(keyboardAvailable());

  $effect(() => {
    if (action === 'scene' && scenes.length === 0) {
      // Scenes and scripts: a reward may run either; the server allows only these two.
      Promise.all(['scene', 'script'].map((d) => api<{ entities: typeof scenes }>(`/admin/ha-entities?domain=${d}`).then((r) => r.entities).catch(() => [])))
        .then(([a, b]) => (scenes = [...a!, ...b!]));
    }
  });

  const step = (d: number): void => {
    cost = Math.min(10000, Math.max(1, cost + d));
  };
  const valid = $derived(title.trim().length > 0 && memberId > 0 && (action === 'celebrate' || scene !== null));

  async function save(): Promise<void> {
    error = '';
    const body = { member_id: memberId, title: title.trim(), icon, cost, recurring, action, scene_entity: action === 'scene' ? scene : null, active };
    try {
      if (init) await api(`/admin/rewards/${init.id}`, { method: 'PATCH', body });
      else await api('/admin/rewards', { method: 'POST', body });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }

  async function remove(): Promise<void> {
    if (!init) return;
    if (!armed.confirm()) return;
    try {
      await api(`/admin/rewards/${init.id}`, { method: 'DELETE', body: {} });
      ondone();
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
</script>

<!-- Compact rows: label left, one control right; long choices in dropdowns. -->
{#snippet sw(on: boolean, label: string, set: (v: boolean) => void)}
  <button type="button" class="fh-sw" class:on role="switch" aria-checked={on} aria-label={label} onclick={() => set(!on)}><span></span></button>
{/snippet}
<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.forWhom')}</span>
  <Select label={t('familyAdmin.forWhom')} value={String(memberId)} onchange={(v) => (memberId = Number(v))}
    options={members.map((m) => ({ value: String(m.id), label: `${m.avatar} ${m.name}` }))} />
</div>

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.rewardTitle')}</span>
  {#if canType}
    <input class="fh-input" maxlength="40" bind:value={title} autocomplete="off" aria-label={t('familyAdmin.rewardTitle')} />
  {:else}
    <span class="fh-note">{init ? init.title : t('familyAdmin.needIngress')}</span>
  {/if}
</div>

<div class="fh-srow stack">
  <span class="fh-lbl">{t('familyAdmin.icon')}</span>
  <div class="fh-picks">
    {#each REWARD_ICONS as i}
      <button type="button" class="fh-btn fh-emoji" class:on={icon === i} onclick={() => (icon = i)} aria-pressed={icon === i}>{i}</button>
    {/each}
  </div>
</div>

<div class="fh-srow wrap">
  <span class="fh-lbl">{t('familyAdmin.cost')}</span>
  <div class="fh-stepper">
    <button type="button" class="fh-btn" onclick={() => step(-10)}>−10</button>
    <button type="button" class="fh-btn" onclick={() => step(-1)}>−1</button>
    <output>{cost}</output>
    <button type="button" class="fh-btn" onclick={() => step(1)}>+1</button>
    <button type="button" class="fh-btn" onclick={() => step(10)}>+10</button>
  </div>
</div>

<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.onReach')}</span>
  <div class="fh-seg">
    <button type="button" class:on={action === 'celebrate'} aria-pressed={action === 'celebrate'} onclick={() => (action = 'celebrate')}>🎉 {t('familyAdmin.actionCelebrate')}</button>
    <button type="button" class:on={action === 'scene'} aria-pressed={action === 'scene'} onclick={() => (action = 'scene')}>💡 {t('familyAdmin.actionScene')}</button>
  </div>
</div>
{#if action === 'scene'}
  <div class="fh-srow">
    <span class="fh-lbl">{t('familyAdmin.actionScene')}</span>
    {#if scenes.length}
      <Select label={t('familyAdmin.actionScene')} value={scene} onchange={(v) => (scene = v)}
        options={scenes.map((s) => ({ value: s.entity_id, label: s.name }))} />
    {:else}
      <span class="fh-note">{t('familyAdmin.noScenes')}</span>
    {/if}
  </div>
{/if}

<div class="fh-srow">
  <span class="fh-lbl">🔁 {t('familyAdmin.recurring')}</span>
  {@render sw(recurring, t('familyAdmin.recurring'), (v) => (recurring = v))}
</div>
<div class="fh-srow">
  <span class="fh-lbl">{t('familyAdmin.active')}</span>
  {@render sw(active, t('familyAdmin.active'), (v) => (active = v))}
</div>

{#if error}<p class="fh-err" role="alert">{error}</p>{/if}
<div class="fh-row actions">
  <button type="button" class="fh-btn primary" disabled={!valid} onclick={save}>{t('familyAdmin.save')}</button>
  <button type="button" class="fh-btn" onclick={ondone}>{t('familyAdmin.cancel')}</button>
  {#if init}
    <button type="button" class="fh-btn danger" class:armed={armed.is()} onclick={remove}>{armed.is() ? t('familyAdmin.deleteConfirm') : t('familyAdmin.delete')}</button>
  {/if}
</div>

<style>
  .actions {
    margin-top: 1rem;
  }
</style>
