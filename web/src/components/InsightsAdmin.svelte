<script lang="ts">
  // Admin → Sensors & alerts. Charts are items of the device widgets. Rules: entity + condition + message.
  // SECURITY: the server validates everything again; this UI only offers what the API accepts.
  // COMPLIANCE: an alert message is parent-written free text: keep it short, no personal details.
  import { TwoTap } from '../lib/confirm.svelte';
  import { canType } from '../lib/keyboard.svelte';
  import { untrack } from 'svelte';
  import { api } from '../lib/api';
  import { loadAlerts } from '../lib/insights.svelte';
  import { t } from '../lib/i18n.svelte';
  import { app } from '../lib/store.svelte';
  import { stateWord, twinId } from '../lib/state-words';
  import Icon from './Icon.svelte';
  import Select from './Select.svelte';

  type Rule = {
    id: number; entity_id: string; condition: 'state' | 'above' | 'below' | 'attribute'; attribute: string | null; value: string;
    for_minutes: number; message: string; severity: 'info' | 'warning' | 'critical'; auto_dismiss: boolean; show_on_frame: boolean; active: boolean;
  };
  type Ent = { entity_id: string; name: string };
  const DOMAINS = ['sensor', 'binary_sensor', 'climate', 'lock', 'cover', 'switch', 'light'];
  const QUICK: Record<string, string[]> = {
    binary_sensor: ['on', 'off'], lock: ['unlocked', 'locked'], cover: ['open', 'closed'], switch: ['on', 'off'], light: ['on', 'off'],
    climate: ['heat', 'off'], sensor: ['unavailable'],
  };
  const MINUTES = [0, 5, 10, 15, 30, 60, 120];

  let rules = $state<Rule[]>([]);
  let error = $state('');
  let mode = $state<'list' | 'rule'>('list');
  let ents = $state<Ent[]>([]);
  const ingress = $derived(canType());
  // rule form
  let edit = $state<Rule | null>(null);
  let fDomain = $state('binary_sensor');
  let fEntity = $state('');
  let fCond = $state<Rule['condition']>('state');
  let fAttr = $state('');
  let fValue = $state('on');
  let fMinutes = $state(0);
  let fMessage = $state('');
  let fSeverity = $state<Rule['severity']>('warning');
  let fAuto = $state(true);
  let fFrame = $state(false);
  let fActive = $state(true);
  const armed = new TwoTap();

  async function reload(): Promise<void> {
    try {
      rules = (await api<{ rules: Rule[] }>('/admin/alert-rules')).rules;
      error = '';
      void loadNames(rules);
    } catch {
      error = t('familyAdmin.loadError');
    }
  }
  $effect(() => {
    untrack(() => void reload());
  });

  // Friendly names for the list; an entity Home Assistant does not know keeps its id.
  let names = $state<Ent[]>([]);
  async function loadNames(list: Rule[]): Promise<void> {
    const domains = [...new Set(list.map((r) => r.entity_id.split('.')[0]!))];
    const found = await Promise.all(domains.map((d) => api<{ entities: Ent[] }>(`/admin/ha-entities?domain=${d}`).then((r) => r.entities).catch(() => [])));
    names = found.flat();
  }
  const ruleName = (id: string): string => {
    const e = names.find((x) => x.entity_id === id);
    if (!e) return id;
    return twinId(names, e) ? `${e.name} (${id})` : e.name;
  };
  /** A newly picked thing gets a value it can actually have ("locked", not "on", for a lock). */
  function pickEntity(id: string): void {
    fEntity = id;
    const known = QUICK[id.split('.')[0] ?? ''];
    if (fCond === 'state' && known && !known.includes(fValue)) fValue = known[0]!;
  }
  // Locks, covers, switches...: the choices say it all. Sensors and thermostats can have any value.
  const freeValue = $derived(fCond === 'attribute' || ['sensor', 'climate'].includes(fEntity.split('.')[0] ?? '') || !(QUICK[fEntity.split('.')[0] ?? ''] ?? []).includes(fValue));
  async function loadEnts(domain: string): Promise<void> {
    fDomain = domain;
    try {
      ents = (await api<{ entities: Ent[] }>(`/admin/ha-entities?domain=${domain}`)).entities;
    } catch {
      ents = [];
    }
  }
  function openRule(r: Rule | null): void {
    edit = r;
    fEntity = r?.entity_id ?? '';
    fCond = r?.condition ?? 'state';
    fAttr = r?.attribute ?? '';
    fValue = r?.value ?? 'on';
    fMinutes = r?.for_minutes ?? 0;
    fMessage = r?.message ?? '';
    fSeverity = r?.severity ?? 'warning';
    fAuto = r?.auto_dismiss ?? true;
    fFrame = r?.show_on_frame ?? false;
    fActive = r?.active ?? true;
    armed.reset();
    error = '';
    mode = 'rule';
    void loadEnts(r ? r.entity_id.split('.')[0]! : 'binary_sensor');
  }
  function setCond(c: Rule['condition']): void {
    fCond = c;
    if ((c === 'above' || c === 'below') && !Number.isFinite(Number(fValue))) fValue = '0';
  }
  const numValue = $derived(Number(fValue));
  function step(d: number): void {
    fValue = String(Math.round(((Number.isFinite(numValue) ? numValue : 0) + d) * 10) / 10);
  }
  // "Test" checks the draft rule against the entity's current state (nothing saved).
  let tested = $state<{ found: boolean; value: string | null; unit: string | null; matches: boolean } | null>(null);
  async function testRule(): Promise<void> {
    tested = null;
    error = '';
    const body: Record<string, unknown> = { entity_id: fEntity, condition: fCond, value: fValue, for_minutes: fMinutes, severity: fSeverity, message: fMessage.trim() || '—' };
    if (fCond === 'attribute') body.attribute = fAttr.trim();
    try {
      tested = await api('/admin/alert-rules/test', { method: 'POST', body });
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  $effect(() => {
    void [fEntity, fCond, fValue, fAttr];
    tested = null;
  });
  async function saveRule(): Promise<void> {
    const body: Record<string, unknown> = {
      entity_id: fEntity, condition: fCond, value: fValue, for_minutes: fMinutes, severity: fSeverity,
      auto_dismiss: fAuto, show_on_frame: fFrame, active: fActive,
    };
    if (fCond === 'attribute') body.attribute = fAttr.trim();
    if (ingress) body.message = fMessage.trim();
    error = '';
    try {
      if (edit) await api(`/admin/alert-rules/${edit.id}`, { method: 'PATCH', body });
      else await api('/admin/alert-rules', { method: 'POST', body });
      mode = 'list';
      await Promise.all([reload(), loadAlerts()]);
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  async function removeRule(): Promise<void> {
    if (!edit) return;
    if (!armed.confirm()) return;
    error = '';
    try {
      await api(`/admin/alert-rules/${edit.id}`, { method: 'DELETE' });
      mode = 'list';
      await Promise.all([reload(), loadAlerts()]);
    } catch {
      error = t('familyAdmin.saveError');
    }
  }
  const condText = (r: Rule): string =>
    r.condition === 'above' ? `> ${r.value}` : r.condition === 'below' ? `< ${r.value}` : r.condition === 'attribute' ? `${r.attribute} = ${r.value}` : `${t('trig.op.is')} ${stateWord(r.value)}`;
  const canSave = $derived(!!fEntity && fValue.trim() !== '' && (ingress ? !!fMessage.trim() : !!edit) && (fCond !== 'attribute' || /^[a-z0-9_]{1,40}$/.test(fAttr.trim())));
</script>


{#if mode === 'rule'}
  <p class="fh-label">{t('insightsAdmin.entity')}</p>
  <div class="fh-row">
    {#each DOMAINS as d}
      <button type="button" class="fh-btn" class:on={fDomain === d} onclick={() => loadEnts(d)}>{t(`insightsAdmin.domain.${d}`)}</button>
    {/each}
  </div>
  {#if ents.length}
    <Select search label={t('insightsAdmin.entity')} value={fEntity} onchange={pickEntity}
      options={ents.map((e) => ({ value: e.entity_id, label: e.name, sub: twinId(ents, e) }))} />
  {:else}
    <p class="fh-note">{t('insightsAdmin.noEntities')}</p>
  {/if}
  <p class="fh-label">{t('insightsAdmin.condition')}</p>
  <div class="fh-row">
    {#each ['state', 'above', 'below', 'attribute'] as const as c}
      <button type="button" class="fh-btn" class:on={fCond === c} onclick={() => setCond(c)}>{t(`insightsAdmin.cond.${c}`)}</button>
    {/each}
  </div>
  {#if fCond === 'attribute'}
    <p class="fh-label">{t('insightsAdmin.attribute')}</p>
    {#if ingress}<input class="fh-input" maxlength="40" bind:value={fAttr} autocomplete="off" />{:else}<p class="fh-note">{fAttr || '—'}</p>{/if}
  {/if}
  <p class="fh-label">{t('insightsAdmin.value')}</p>
  {#if fCond === 'above' || fCond === 'below'}
    <div class="fh-stepper">
      <button type="button" class="fh-btn" onclick={() => step(-10)}>−10</button>
      <button type="button" class="fh-btn" onclick={() => step(-1)}>−1</button>
      <output>{fValue}</output>
      <button type="button" class="fh-btn" onclick={() => step(1)}>+1</button>
      <button type="button" class="fh-btn" onclick={() => step(10)}>+10</button>
    </div>
  {:else}
    <div class="fh-row">
      {#each QUICK[fEntity.split('.')[0] ?? ''] ?? [] as q}
        <button type="button" class="fh-btn" class:on={fValue === q} onclick={() => (fValue = q)}>{fCond === 'state' ? stateWord(q) : q}</button>
      {/each}
    </div>
    {#if ingress && freeValue}<input class="fh-input" maxlength="40" bind:value={fValue} autocomplete="off" aria-label={t('insightsAdmin.value')} />{/if}
  {/if}
  <p class="fh-label">{t('insightsAdmin.message')}</p>
  {#if ingress}<input class="fh-input" maxlength="80" bind:value={fMessage} autocomplete="off" aria-label={t('insightsAdmin.message')} />{:else}<p class="fh-note">{fMessage || '—'}</p>{/if}
  <details class="more">
    <summary>{t('insightsAdmin.more')}</summary>
    <div class="fh-srow"><span class="fh-lbl">{t('insightsAdmin.forMinutes')}</span>
      <Select label={t('insightsAdmin.forMinutes')} value={String(fMinutes)} onchange={(v) => (fMinutes = Number(v))}
        options={(MINUTES.includes(fMinutes) ? MINUTES : [fMinutes, ...MINUTES]).map((m) => ({ value: String(m), label: m === 0 ? t('insightsAdmin.now') : `${m} min` }))} />
    </div>
    <div class="fh-srow"><span class="fh-lbl">{t('insightsAdmin.severity')}</span>
      <Select label={t('insightsAdmin.severity')} value={fSeverity} onchange={(v) => (fSeverity = v as Rule['severity'])}
        options={(['info', 'warning', 'critical'] as const).map((s) => ({ value: s, label: t(`alerts.severity.${s}`) }))} />
    </div>
    {#snippet sw(on: boolean, label: string, set: (v: boolean) => void)}
      <div class="fh-srow"><span class="fh-lbl">{label}</span>
        <button type="button" class="fh-sw" class:on role="switch" aria-checked={on} aria-label={label} onclick={() => set(!on)}><span></span></button>
      </div>
    {/snippet}
    {@render sw(fAuto, t('insightsAdmin.autoDismiss'), (v) => (fAuto = v))}
    {@render sw(fFrame, t('insightsAdmin.showOnFrame'), (v) => (fFrame = v))}
    {@render sw(fActive, t('insightsAdmin.active'), (v) => (fActive = v))}
  </details>
  <div class="fh-row gap">
    <button type="button" class="fh-btn" disabled={!fEntity || fValue.trim() === ''} onclick={testRule}>{t('insightsAdmin.test')}</button>
    {#if tested}
      <p class="fh-note tested" role="status">
        {#if !tested.found}{t('insightsAdmin.testMissing')}{:else}{t('insightsAdmin.testNow', { value: tested.unit ? `${tested.value ?? '—'} ${tested.unit}` : stateWord(tested.value ?? '—') })} · <b>{tested.matches ? t('insightsAdmin.testYes') : t('insightsAdmin.testNo')}</b>{/if}
      </p>
    {/if}
  </div>
  <div class="fh-row gap">
    <button type="button" class="fh-btn primary" disabled={!canSave} onclick={saveRule}>{t('familyAdmin.save')}</button>
    <button type="button" class="fh-btn" onclick={() => (mode = 'list')}>{t('familyAdmin.cancel')}</button>
    {#if edit}<button type="button" class="fh-btn danger" class:armed={armed.is()} onclick={removeRule}>{armed.is() ? t('familyAdmin.deleteConfirm') : t('familyAdmin.delete')}</button>{/if}
  </div>
{:else}

  <h3 class="fh-label">{t('insightsAdmin.rules')}</h3>
  <ul class="fh-list">
    {#each rules as r (r.id)}
      <li class="fh-item" class:inactive={!r.active}>
        <span class="grow">{r.message}<small>{ruleName(r.entity_id)} {condText(r)}{r.for_minutes ? ` · ${r.for_minutes} min` : ''} · {t(`alerts.severity.${r.severity}`)}</small></span>
        <button type="button" class="fh-btn" onclick={() => openRule(r)}>{t('familyAdmin.edit')}</button>
      </li>
    {/each}
  </ul>
  <button type="button" class="add" disabled={!ingress} onclick={() => openRule(null)}><Icon name="plus" size={22} /> {t('insightsAdmin.addRule')}</button>
{/if}
{#if error}<p class="fh-err" role="alert">{error}</p>{/if}

<style>
  .add {
    min-height: 4rem;
    margin-bottom: 1.4rem;
    padding: 0 1.4rem;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    border: 0.12rem solid var(--ink);
    border-radius: var(--r-lg);
    background: transparent;
    font-weight: 700;
    font-size: var(--fs-sm);
  }
  .add:disabled {
    opacity: 0.35;
  }
  .gap {
    margin: 0.8rem 0 0.4rem;
  }
  .more summary {
    min-height: var(--tap);
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 700;
  }
  .inactive {
    opacity: 0.55;
  }
</style>
