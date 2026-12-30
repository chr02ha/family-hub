<script lang="ts">
  // Edit mode: one room on a floor plan: name, a temperature and a humidity sensor shown inside it,
  // and its rectangle in % of the plan image (sliders: drawing on a small plan by finger is imprecise).
  // SECURITY: admin session; the server validates every field and accepts only sensors the picker offers.
  // COMPLIANCE: a room name describes the home's layout (e.g. "Ana's room"); first names only, kept with the plan.
  import { TwoTap } from '../lib/confirm.svelte';
  import { api } from '../lib/api';
  import { canType } from '../lib/keyboard.svelte';
  import { loadDashboard, type Plan, type PlanRoom } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import Select from './Select.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { plan, room, onclose }: { plan: Plan; room: PlanRoom | null; onclose: () => void } = $props();

  interface CatEntity { entity_id: string; name: string; kind: string; device_class?: string | null }
  // svelte-ignore state_referenced_locally
  const init = room;
  let name = $state(init?.name ?? '');
  let x = $state(init?.x ?? 25);
  let y = $state(init?.y ?? 25);
  let w = $state(init?.w ?? 50);
  let h = $state(init?.h ?? 50);
  let temp = $state<string | null>(init?.temp_entity ?? null);
  let hum = $state<string | null>(init?.hum_entity ?? null);
  let catalog = $state<CatEntity[]>([]);
  let error = $state('');
  const sure = new TwoTap();

  $effect(() => {
    api<{ entities: CatEntity[] }>('/admin/catalog')
      .then((c) => (catalog = c.entities.filter((e) => e.kind === 'sensor')))
      .catch(() => (error = t('devices.loadError')));
  });
  const options = (dc: string, cur: string | null) => [
    { value: '', label: t('plans.roomNoSensor') },
    ...catalog.filter((e) => e.device_class === dc || e.entity_id === cur).map((e) => ({ value: e.entity_id, label: e.name })),
  ];
  // Keep the rectangle on the image while a slider moves.
  $effect(() => {
    if (x + w > 100) w = Math.max(2, 100 - x);
    if (y + h > 100) h = Math.max(2, 100 - y);
  });

  async function save(): Promise<void> {
    error = '';
    if (!name.trim()) {
      error = t('plans.roomNameNeeded');
      return;
    }
    const body = { name: name.trim(), x, y, w, h, temp_entity: temp, hum_entity: hum };
    try {
      if (init) await api(`/admin/plans/${plan.id}/rooms/${init.id}`, { method: 'PATCH', body });
      else await api(`/admin/plans/${plan.id}/rooms`, { method: 'POST', body });
      await loadDashboard();
      onclose();
    } catch {
      error = t('admin.saveError');
    }
  }
  async function remove(): Promise<void> {
    if (!init) return;
    if (!sure.confirm()) return;
    try {
      await api(`/admin/plans/${plan.id}/rooms/${init.id}`, { method: 'DELETE', body: {} });
      await loadDashboard();
      onclose();
    } catch {
      error = t('admin.saveError');
    }
  }
</script>

<SheetFrame label={init ? t('plans.editRoom') : t('plans.addRoom')} {onclose}>
  <h2>{init ? init.name : t('plans.addRoom')}</h2>
  {#if canType()}
    <label class="fh-label" for="room-name">{t('plans.roomName')}</label>
    <input id="room-name" class="fh-input" type="text" maxlength="24" bind:value={name} />
  {/if}
  <div class="sensors">
    <Select label={t('plans.roomTemp')} value={temp ?? ''} options={options('temperature', temp)} onchange={(v) => (temp = v || null)} />
    <Select label={t('plans.roomHum')} value={hum ?? ''} options={options('humidity', hum)} onchange={(v) => (hum = v || null)} />
  </div>
  <p class="fh-label">{t('plans.roomArea')}</p>
  <div class="rect">
    {#each [['x', t('plans.roomLeft')], ['y', t('plans.roomTop')], ['w', t('plans.roomWidth')], ['h', t('plans.roomHeight')]] as [k, lbl] (k)}
      <label class="sl">
        <span>{lbl} <b>{Math.round(k === 'x' ? x : k === 'y' ? y : k === 'w' ? w : h)}%</b></span>
        {#if k === 'x'}<input type="range" min="0" max="98" step="1" bind:value={x} />
        {:else if k === 'y'}<input type="range" min="0" max="98" step="1" bind:value={y} />
        {:else if k === 'w'}<input type="range" min="2" max={100 - x} step="1" bind:value={w} />
        {:else}<input type="range" min="2" max={100 - y} step="1" bind:value={h} />{/if}
      </label>
    {/each}
  </div>
  {#if error}<p class="fh-error" role="alert">{error}</p>{/if}
  <div class="fh-row actions">
    <button type="button" class="fh-btn primary" onclick={save}>{t('plans.save')}</button>
    {#if init}<button type="button" class="fh-btn danger" class:armed={sure.is()} onclick={remove}>{sure.is() ? t('plans.roomDeleteSure') : t('plans.roomDelete')}</button>{/if}
  </div>
</SheetFrame>

<style>
  .sensors {
    display: grid;
    gap: 0.8rem;
    margin: 1rem 0;
  }
  .rect {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem 1.6rem;
  }
  .sl {
    display: grid;
    gap: 0.2rem;
    font-size: var(--fs-sm);
  }
  .sl input {
    width: 100%;
    height: var(--tap);
    accent-color: var(--ink);
  }
  .actions {
    margin-top: 1.4rem;
    justify-content: space-between;
  }
</style>
