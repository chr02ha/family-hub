<script lang="ts">
  import { mdiHistory, mdiPencilOutline } from '@mdi/js';
  import { canType } from '../lib/keyboard.svelte';
  import { api } from '../lib/api';
  import { loadFamilyAdmin, type Chore, type FamilyData, type Member, type Reward } from '../lib/family-admin';
  import { loadFamily } from '../lib/family.svelte';
  import { app } from '../lib/store.svelte';
  import HaHead from './HaHead.svelte';
  import { formatDateTimeShort, t } from '../lib/i18n.svelte';
  import AutoTicksAdmin from './AutoTicksAdmin.svelte';
  import ChoreForm from './ChoreForm.svelte';
  import MemberForm from './MemberForm.svelte';
  import RewardForm from './RewardForm.svelte';

  type Edit = { kind: 'member'; item: Member | null } | { kind: 'chore'; item: Chore | null } | { kind: 'reward'; item: Reward | null } | { kind: 'ledger'; member: Member };
  let data = $state<FamilyData | null>(null);
  let edit = $state<Edit | null>(null);
  let error = $state('');
  let ledger = $state<Array<{ id: number; kind: string; amount: number; ref_type: string; created_at: string }>>([]);

  async function reload(): Promise<void> {
    try {
      data = await loadFamilyAdmin();
      error = '';
    } catch {
      error = t('familyAdmin.loadError');
    }
  }
  $effect(() => {
    void reload();
  });

  async function done(): Promise<void> {
    edit = null;
    await reload();
    await loadFamily();
  }

  async function openLedger(m: Member): Promise<void> {
    edit = { kind: 'ledger', member: m };
    try {
      ledger = (await api<{ ledger: typeof ledger }>(`/admin/ledger?member_id=${m.id}`)).ledger;
    } catch {
      ledger = [];
    }
  }

  const memberName = (id: number): string => data?.members.find((m) => m.id === id)?.name ?? '?';
  const when = formatDateTimeShort;
</script>

{#if !data}
  <p class="fh-note">…</p>
{:else if edit?.kind === 'member'}
  <MemberForm member={edit.item} ondone={done} />
{:else if edit?.kind === 'chore'}
  <ChoreForm chore={edit.item} members={data.members} ondone={done} />
{:else if edit?.kind === 'reward'}
  <RewardForm reward={edit.item} members={data.members} ondone={done} />
{:else if edit?.kind === 'ledger'}
  <h3 class="fh-label">{t('familyAdmin.ledgerTitle', { name: edit.member.name })}</h3>
  <ul class="fh-list">
    {#each ledger as l (l.id)}
      <li class="fh-item"><span class="grow">{t(`familyAdmin.ledgerKind.${l.kind}`)}<small>{when(l.created_at)}</small></span><strong>{l.amount > 0 ? '+' : ''}{l.amount}</strong></li>
    {:else}
      <li class="fh-note">{t('familyAdmin.ledgerEmpty')}</li>
    {/each}
  </ul>
  <div class="fh-row back"><button type="button" class="fh-btn" onclick={() => (edit = null)}>{t('familyAdmin.back')}</button></div>
{:else}
  {#snippet ic(d: string)}<svg viewBox="0 0 24 24" aria-hidden="true"><path {d} fill="currentColor" /></svg>{/snippet}
  <h3 class="fh-label">{t('familyAdmin.members')}</h3>
  <ul class="fh-list">
    {#each data.members as m (m.id)}
      <li class="fh-item" style:--mc="var(--m-{m.color})">
        <span class="dot" aria-hidden="true">{m.avatar}</span>
        <span class="grow">{m.name}<small>{m.role === 'child' ? t('familyAdmin.childAge', { age: m.age ?? '' }) : t('familyAdmin.parent')}</small></span>
        <button type="button" class="fh-round" onclick={() => openLedger(m)} aria-label={t('familyAdmin.history')} title={t('familyAdmin.history')}>{@render ic(mdiHistory)}</button>
        <button type="button" class="fh-round" onclick={() => (edit = { kind: 'member', item: m })} aria-label={t('familyAdmin.edit')} title={t('familyAdmin.edit')}>{@render ic(mdiPencilOutline)}</button>
      </li>
    {/each}
  </ul>
  {#if app.full}
    <div class="fh-row add"><button type="button" class="fh-btn" disabled={!canType()} onclick={() => (edit = { kind: 'member', item: null })}>+ {t('familyAdmin.addMember')}</button></div>
  {/if}

  <h3 class="fh-label">{t('familyAdmin.chores')}</h3>
  <ul class="fh-list">
    {#each data.chores as c (c.id)}
      <li class="fh-item" class:inactive={!c.active}>
        <span class="dot" aria-hidden="true">{c.icon}</span>
        <span class="grow">{c.title}<small>{t(`family.part.${c.part_of_day}`)} · {t(`familyAdmin.modes.${c.assign_mode}`)} · +{c.points} · {c.assignees.map(memberName).join(', ')}</small></span>
        <button type="button" class="fh-round" onclick={() => (edit = { kind: 'chore', item: c })} aria-label={t('familyAdmin.edit')} title={t('familyAdmin.edit')}>{@render ic(mdiPencilOutline)}</button>
      </li>
    {/each}
  </ul>
  <div class="fh-row add"><button type="button" class="fh-btn" disabled={!canType() || data.members.length === 0} onclick={() => (edit = { kind: 'chore', item: null })}>+ {t('familyAdmin.addChore')}</button></div>

  <h3 class="fh-label">{t('familyAdmin.rewards')}</h3>
  <ul class="fh-list">
    {#each data.rewards as r (r.id)}
      <li class="fh-item" class:inactive={!r.active}>
        <span class="dot" aria-hidden="true">{r.icon}</span>
        <span class="grow">{r.title}<small>{memberName(r.member_id)} · {r.cost} {t('family.pts')}{r.recurring ? ' · 🔁' : ''}{r.action === 'scene' ? ' · 💡' : ''}</small></span>
        <button type="button" class="fh-round" onclick={() => (edit = { kind: 'reward', item: r })} aria-label={t('familyAdmin.edit')} title={t('familyAdmin.edit')}>{@render ic(mdiPencilOutline)}</button>
      </li>
    {/each}
  </ul>
  <div class="fh-row add"><button type="button" class="fh-btn" disabled={!canType() || data.members.length === 0} onclick={() => (edit = { kind: 'reward', item: null })}>+ {t('familyAdmin.addReward')}</button></div>

  {#if app.full}
    <HaHead />
    <AutoTicksAdmin fam={data} />
  {/if}
{/if}
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}

<style>
  .dot {
    width: 3rem;
    font-size: var(--fs-lg);
    text-align: center;
  }
  .add,
  .back {
    margin: 0.6rem 0 0.4rem;
  }
  .inactive {
    opacity: 0.55;
  }
</style>
