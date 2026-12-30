<script lang="ts">
  // Parent decisions from the wall: approve/reject chores, redeem a reward. Always behind the PIN
  // (or HA Ingress); on the kiosk the PIN session ends when the sheet closes.
  import { TwoTap } from '../lib/confirm.svelte';
  import { dialog } from '../lib/dialog';
  import { api } from '../lib/api';
  import { fam, loadFamily, type BoardMember } from '../lib/family.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app, endKioskSession, loginWithPin } from '../lib/store.svelte';
  import PinPad from './PinPad.svelte';

  type Want = { kind: 'approvals' } | { kind: 'redeem'; member: BoardMember };
  let { want, onclose }: { want: Want; onclose: () => void } = $props();

  interface Approval {
    id: number;
    member_id: number;
    chore_title: string;
    chore_icon: string;
    points: number;
    day: string;
  }
  let error = $state('');
  let busy = $state(false);
  const rejecting = new TwoTap();
  let approvals = $state<Approval[]>([]);

  async function loadApprovals(): Promise<void> {
    try {
      approvals = (await api<{ approvals: Approval[] }>('/admin/approvals')).approvals;
    } catch {
      error = t('admin.saveError');
    }
  }

  $effect(() => {
    if (app.admin && want.kind === 'approvals') void loadApprovals();
  });

  async function login(pin: string): Promise<void> {
    busy = true;
    error = '';
    const err = await loginWithPin(pin);
    busy = false;
    if (err) error = (err.key ? t(err.key, err.params) : '');
  }

  async function decide(id: number, what: 'approve' | 'reject'): Promise<void> {
    if (what === 'reject' && !rejecting.confirm(id)) return;
    rejecting.reset();
    error = '';
    busy = true;
    try {
      await api(`/admin/approvals/${id}/${what}`, { method: 'POST', body: {} });
      approvals = approvals.filter((a) => a.id !== id);
      await loadFamily();
      if (approvals.length === 0) close();
    } catch {
      error = t('admin.saveError');
    } finally {
      busy = false;
    }
  }

  async function redeem(): Promise<void> {
    if (want.kind !== 'redeem' || !want.member.goal) return;
    busy = true;
    try {
      await api(`/admin/rewards/${want.member.goal.id}/redeem`, { method: 'POST', body: {} });
      await loadFamily();
      close();
    } catch {
      error = t('family.redeemError');
    } finally {
      busy = false;
    }
  }

  function close(): void {
    endKioskSession();
    onclose();
  }

  const memberOf = (id: number): BoardMember | undefined => fam.board?.members.find((m) => m.id === id);
</script>

<div class="scrim" role="presentation" onclick={close}></div>
<div class="sheet" role="dialog" aria-modal="true" use:dialog={close} aria-label={t('family.parentTitle')}>
  <button type="button" class="fh-btn close" onclick={close} aria-label={t('admin.close')}>✕</button>
  {#if !app.admin}
    {#if !app.pinSet}
      <p class="fh-note">{t('admin.needHaAdmin')}</p>
    {:else}
      <PinPad title={t('family.parentPin')} {error} {busy} onsubmit={login} />
    {/if}
  {:else if want.kind === 'approvals'}
    <h2>{t('family.approvalsTitle')}</h2>
    {#if approvals.length === 0}<p class="fh-note">{t('family.noApprovals')}</p>{/if}
    <ul class="fh-list">
      {#each approvals as a (a.id)}
        {@const m = memberOf(a.member_id)}
        <li class="fh-item">
          <span class="big" aria-hidden="true">{a.chore_icon}</span>
          <span class="grow"><strong>{a.chore_title}</strong><small>{m?.avatar} {m?.name} · +{a.points}</small></span>
          <button type="button" class="fh-btn" class:danger={rejecting.is(a.id)} class:armed={rejecting.is(a.id)} disabled={busy} onclick={() => decide(a.id, 'reject')}>{rejecting.is(a.id) ? t('edit.sure') : t('family.reject')}</button>
          <button type="button" class="fh-btn primary" disabled={busy} onclick={() => decide(a.id, 'approve')}>{t('family.approve')}</button>
        </li>
      {/each}
    </ul>
  {:else if want.member.goal}
    <h2>{want.member.goal.icon} {want.member.goal.title}</h2>
    <p class="fh-note">{t('family.redeemBody', { name: want.member.name, cost: want.member.goal.cost, have: want.member.balance })}</p>
    <button type="button" class="fh-btn primary wide" disabled={busy || want.member.balance < want.member.goal.cost} onclick={redeem}>
      {t('family.redeem', { cost: want.member.goal.cost })}
    </button>
  {/if}
  {#if error && app.admin}<p class="fh-err" role="alert">{error}</p>{/if}
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
  }
  .sheet {
    position: fixed;
    /* Centered with margin:auto, not translate(-50%): a fractional translate blurs text in Chromium. */
    inset: 0;
    margin: auto;
    height: fit-content;
    width: 52rem;
    max-width: calc(100vw - 2rem);
    max-height: 70rem;
    overflow-y: auto;
    padding: 2.6rem 2.8rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    border: 0;
  }
  h2 {
    margin: 0 0 1.2rem;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
  .big {
    font-size: var(--fs-xl);
  }
  .wide {
    width: 100%;
    min-height: var(--tap-md);
  }
</style>
