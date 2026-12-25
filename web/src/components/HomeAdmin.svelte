<script lang="ts">
  // Admin → Home: physical and virtual buttons, NVR cameras, phone notifications, announcements, "what stopped
  // answering" (energy and car sensors are chosen from their widget's pencil). Same look as Admin → General:
  // collapsible sections, one setting per row (label left, control right).
  // SECURITY: every choice is validated again by the server (server/home-config.ts: shapes, entity domains, limits).
  // COMPLIANCE: phones are HA notify service names; approval notifications carry a fixed text without the child's name.
  import { mdiTrashCanOutline } from '@mdi/js';
  import { api } from '../lib/api';
  import { loadFamilyAdmin, type FamilyData } from '../lib/family-admin';
  import { sinceText } from '../lib/entity-text';
  import { formatNumber, t } from '../lib/i18n.svelte';
  import { app, moduleOn, nvrReady, type Settings, type Trigger, type TriggerCond } from '../lib/store.svelte';
  import type { CatEntity } from './EntityPicker.svelte';
  import LoadError from './LoadError.svelte';
  import P from './P.svelte';
  import Select, { type Option } from './Select.svelte';

  interface Sources { events: Array<{ entity_id: string; name: string; types: string[] }>; tts: Array<{ entity_id: string; name: string }>; phones: string[] }
  let cat = $state<CatEntity[]>([]);
  let src = $state<Sources>({ events: [], tts: [], phones: [] });
  let fam = $state<FamilyData | null>(null);
  let silent = $state<Array<{ entity_id: string; name: string; since: string | null }>>([]);
  let err = $state('');
  let armed = $state('');

  let failed = $state(false);
  // Everything this tab offers, read once when it opens (admin only; the catalog includes silent entities here).
  function loadOffered(): void {
    failed = false;
    const fail = (): boolean => (failed = true);
    void api<{ entities: CatEntity[] }>('/admin/catalog?all=1').then((r) => (cat = r.entities)).catch(fail);
    void api<Sources>('/admin/home/sources').then((r) => (src = r)).catch(fail);
    void loadFamilyAdmin().then((r) => (fam = r)).catch(fail);
    void api<{ entities: typeof silent }>('/admin/home/unavailable').then((r) => (silent = r.entities)).catch(fail);
  }
  $effect(() => {
    loadOffered();
  });

  async function save(patch: Partial<Settings>): Promise<boolean> {
    try {
      app.settings = await api<Settings>('/settings', { method: 'PUT', body: patch });
      err = '';
      return true;
    } catch (e) {
      // A camera that a physical button opens cannot leave the NVR list (server 400 camera_in_button).
      err = (e as { message?: string }).message === 'camera_in_button' ? t('home.cameraInButton') : t('home.invalid');
      return false;
    }
  }
  function twoTaps(key: string, run: () => void): void {
    if (armed !== key) {
      armed = key;
      return;
    }
    armed = '';
    run();
  }

  const NONE: Option = { value: '', label: '—' };
  const opts = (f: (e: CatEntity) => boolean): Option[] => [
    NONE,
    ...cat.filter(f).map((e) => ({ value: e.entity_id, label: e.name, sub: [e.unit, e.entity_id].filter(Boolean).join(' · ') })),
  ];
  const choreO = $derived<Option[]>([NONE, ...(fam?.chores ?? []).map((c) => ({ value: String(c.id), label: c.title }))]);
  const memberO = $derived<Option[]>([NONE, ...(fam?.members ?? []).map((m) => ({ value: String(m.id), label: m.name }))]);
  const nameOf = (id: string | null): string => (id ? (cat.find((e) => e.entity_id === id)?.name ?? id) : '—');
  const choreName = (id: number | null): string => fam?.chores.find((c) => c.id === id)?.title ?? '—';
  const memberName = (id: number | null): string => fam?.members.find((m) => m.id === id)?.name ?? '—';


  /** Actions on offer: the ones of the modules that are on. */
  const actionsO = $derived<Option[]>(
    [...(app.settings.frame_enabled ? ['frame'] : []), 'next_page', ...(moduleOn('family') ? ['chore'] : []), ...(nvrReady() ? ['nvr'] : [])].map((x) => ({ value: x, label: t(`home.action.${x}`) })),
  );

  // ---- buttons
  let bt = $state({ entity: '', type: '', action: 'frame', chore: '', member: '', camera: '' });
  const btTypes = $derived<Option[]>([NONE, ...(src.events.find((e) => e.entity_id === bt.entity)?.types ?? []).map((x) => ({ value: x, label: x }))]);
  const btOk = $derived(!!bt.entity && !!bt.type && actionsO.some((o) => o.value === bt.action) && (bt.action !== 'chore' || (!!bt.chore && !!bt.member)));
  async function addButton(): Promise<void> {
    const b = {
      entity_id: bt.entity,
      event_type: bt.type,
      action: bt.action as 'frame' | 'next_page' | 'chore' | 'nvr',
      chore_id: bt.action === 'chore' ? Number(bt.chore) : null,
      member_id: bt.action === 'chore' ? Number(bt.member) : null,
      // The NVR view, optionally one camera alone (e.g. the doorbell's): only a camera of the NVR list.
      ...(bt.action === 'nvr' ? { camera_id: bt.camera || null } : {}),
    };
    if (await save({ buttons: [...app.settings.buttons, b] })) bt = { entity: '', type: '', action: 'frame', chore: '', member: '', camera: '' };
  }

  // ---- virtual buttons: a condition becomes true (+ another entity, a time window) → the same actions.
  type Op = TriggerCond['op'];
  const OPS: Op[] = ['is', 'not', 'above', 'below'];
  const ONOFF = /^(binary_sensor|switch|light|fan|input_boolean)\./;
  const blankTg = () => ({ entity: '', op: 'is' as Op, value: '', andEntity: '', andOp: 'is' as Op, andValue: '', from: '', to: '', action: 'nvr', chore: '', member: '', camera: '' });
  let tg = $state(blankTg());
  const allO = $derived(opts(() => true));
  const HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  const condOk = (e: string, op: Op, v: string): boolean => !!e && (op === 'is' || op === 'not' ? !!v.trim() : v.trim() !== '' && Number.isFinite(Number(v.replace(',', '.'))));
  const tgOk = $derived(
    condOk(tg.entity, tg.op, tg.value) && (!tg.andEntity || condOk(tg.andEntity, tg.andOp, tg.andValue)) && !!tg.from === !!tg.to && (!tg.from || tg.from !== tg.to)
      && actionsO.some((o) => o.value === tg.action) && (tg.action !== 'chore' || (!!tg.chore && !!tg.member)),
  );
  const condOf = (e: string, op: Op, v: string): TriggerCond => ({ entity_id: e, op, value: op === 'is' || op === 'not' ? v.trim() : Number(v.replace(',', '.')) });
  async function addTrigger(): Promise<void> {
    const x: Trigger = {
      when: condOf(tg.entity, tg.op, tg.value),
      and: tg.andEntity ? condOf(tg.andEntity, tg.andOp, tg.andValue) : null,
      from: tg.from || null,
      to: tg.to || null,
      action: tg.action as Trigger['action'],
      chore_id: tg.action === 'chore' ? Number(tg.chore) : null,
      member_id: tg.action === 'chore' ? Number(tg.member) : null,
      camera_id: tg.action === 'nvr' ? tg.camera || null : null,
    };
    if (await save({ triggers: [...app.settings.triggers, x] })) tg = blankTg();
  }
  const stateWord = (v: string | number): string => (v === 'on' ? t('trig.on') : v === 'off' ? t('trig.off') : String(v));
  const condText = (c: TriggerCond): string => `${nameOf(c.entity_id)} ${t(`trig.op.${c.op}`)} ${typeof c.value === 'number' ? formatNumber(c.value) : stateWord(c.value)}`;
  const actionText = (b: { action: string; chore_id: number | null; member_id: number | null; camera_id?: string | null }): string =>
    t(`home.action.${b.action}`) + (b.action === 'chore' ? `: ${choreName(b.chore_id)} (${memberName(b.member_id)})` : b.action === 'nvr' ? `: ${b.camera_id ? nameOf(b.camera_id) : t('home.nvrGrid')}` : '');

  function togglePhone(p: string): void {
    const cur = app.settings.notify_approvals;
    void save({ notify_approvals: cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p].slice(0, 4) });
  }
  // ---- NVR cameras: order = the order they were switched on (the view shows them in this order).
  const cameras = $derived(cat.filter((e) => e.kind === 'camera'));
  function toggleCamera(id: string): void {
    const cur = app.settings.nvr_cameras;
    void save({ nvr_cameras: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(0, 16) });
  }
  const phoneLabel = (s: string): string => s.replace(/^mobile_app_/, '').replace(/_/g, ' ');
</script>

{#snippet sw(on: boolean, label: string, set: (v: boolean) => void)}
  <button type="button" class="fh-sw" class:on role="switch" aria-checked={on} aria-label={label} onclick={() => set(!on)}><span></span></button>
{/snippet}
{#snippet trash(key: string, label: string, run: () => void)}
  <button type="button" class="fh-round" class:armed={armed === key} aria-label={label} onclick={() => twoTaps(key, run)}><P d={mdiTrashCanOutline} size="1.8rem" /></button>
{/snippet}

<div class="home-admin">
  {#if err}<p class="fh-err" role="alert">{err}</p>{/if}
  {#if failed}<LoadError onretry={loadOffered} />{/if}

  <details class="sec" open>
    <summary>{t('home.buttons')}</summary>
    <p class="hint">{t('home.buttonsHint')}</p>
    <ul class="rows">
      {#each app.settings.buttons as b, i (i)}
        <li class="fh-srow">
          <span class="fh-lbl">{src.events.find((e) => e.entity_id === b.entity_id)?.name ?? b.entity_id} · {b.event_type}
            <small>{actionText(b)}</small></span>
          {@render trash(`bt${i}`, t('home.remove', { name: b.event_type }), () => void save({ buttons: app.settings.buttons.filter((_, j) => j !== i) }))}
        </li>
      {/each}
    </ul>
    {#if src.events.length && app.settings.buttons.length < 20}
      <div class="add">
        <div class="fh-srow"><span class="fh-lbl">{t('home.button')}</span><Select search label={t('home.button')} value={bt.entity} options={[NONE, ...src.events.map((e) => ({ value: e.entity_id, label: e.name, sub: e.entity_id }))]} onchange={(v) => ((bt.entity = v), (bt.type = ''))} /></div>
        <div class="fh-srow"><span class="fh-lbl">{t('home.press')}</span><Select label={t('home.press')} value={bt.type} options={btTypes} onchange={(v) => (bt.type = v)} /></div>
        <div class="fh-srow"><span class="fh-lbl">{t('home.does')}</span>
          <Select label={t('home.does')} value={bt.action} options={actionsO} onchange={(v) => (bt.action = v)} /></div>
        {#if bt.action === 'nvr'}
          <div class="fh-srow"><span class="fh-lbl">{t('home.camera')}</span><Select label={t('home.camera')} value={bt.camera} options={[{ value: '', label: t('home.nvrGrid') }, ...app.settings.nvr_cameras.map((id) => ({ value: id, label: nameOf(id) }))]} onchange={(v) => (bt.camera = v)} /></div>
        {/if}
        {#if bt.action === 'chore'}
          <div class="fh-srow"><span class="fh-lbl">{t('home.chore')}</span><Select label={t('home.chore')} value={bt.chore} options={choreO} onchange={(v) => (bt.chore = v)} /></div>
          <div class="fh-srow"><span class="fh-lbl">{t('home.member')}</span><Select label={t('home.member')} value={bt.member} options={memberO} onchange={(v) => (bt.member = v)} /></div>
        {/if}
        <button type="button" class="fh-btn primary" disabled={!btOk} onclick={addButton}>{t('home.add')}</button>
      </div>
    {/if}
  </details>

  {#snippet condRow(label: string, e: string, op: Op, v: string, set: (k: 'e' | 'op' | 'v', x: string) => void, optional: boolean)}
    {@const cl = optional ? t('trig.andCond') : t('trig.cond')}
    {@const vl = optional ? t('trig.andValue') : t('trig.value')}
    <div class="fh-srow"><span class="fh-lbl">{label}</span>
      <Select search label={label} value={e} options={optional ? [{ value: '', label: t('trig.none') }, ...allO.slice(1)] : allO} onchange={(x) => set('e', x)} /></div>
    {#if e}
      <div class="fh-srow"><span class="fh-lbl">{cl}</span>
        <Select label={cl} value={op} options={OPS.map((o) => ({ value: o, label: t(`trig.op.${o}`) }))} onchange={(x) => set('op', x)} /></div>
      <div class="fh-srow"><span class="fh-lbl">{vl}</span>
        {#if (op === 'is' || op === 'not') && ONOFF.test(e)}
          <Select label={vl} value={v} options={[NONE, { value: 'on', label: t('trig.on') }, { value: 'off', label: t('trig.off') }]} onchange={(x) => set('v', x)} />
        {:else}
          <input class="fh-input" aria-label={vl} value={v} maxlength="60" inputmode={op === 'above' || op === 'below' ? 'decimal' : 'text'}
            data-kb={op === 'above' || op === 'below' ? 'numeric' : undefined} oninput={(ev) => set('v', (ev.currentTarget as HTMLInputElement).value)} />
        {/if}
      </div>
    {/if}
  {/snippet}

  <!-- Virtual buttons: like the physical ones, but a sensor / device state starts them. -->
  <details class="sec">
    <summary>{t('trig.title')} ({app.settings.triggers.length})</summary>
    <p class="hint">{t('trig.hint')}</p>
    <ul class="rows">
      {#each app.settings.triggers as x, i (i)}
        <li class="fh-srow">
          <span class="fh-lbl">{condText(x.when)}
            <small>{x.and ? `${t('trig.and')} ${condText(x.and)} · ` : ''}{x.from ? `${x.from}–${x.to} · ` : ''}{actionText(x)}</small></span>
          {@render trash(`tg${i}`, t('home.remove', { name: nameOf(x.when.entity_id) }), () => void save({ triggers: app.settings.triggers.filter((_, j) => j !== i) }))}
        </li>
      {/each}
    </ul>
    {#if app.settings.triggers.length < 20}
      <div class="add">
        {@render condRow(t('trig.when'), tg.entity, tg.op, tg.value, (k, x) => (k === 'e' ? ((tg.entity = x), (tg.value = '')) : k === 'op' ? ((tg.op = x as Op), (tg.value = '')) : (tg.value = x)), false)}
        {@render condRow(t('trig.andIf'), tg.andEntity, tg.andOp, tg.andValue, (k, x) => (k === 'e' ? ((tg.andEntity = x), (tg.andValue = '')) : k === 'op' ? ((tg.andOp = x as Op), (tg.andValue = '')) : (tg.andValue = x)), true)}
        <div class="fh-srow"><span class="fh-lbl">{t('trig.from')}<small>{t('trig.fromHint')}</small></span>
          <Select label={t('trig.from')} value={tg.from} options={[{ value: '', label: t('trig.always') }, ...HOURS.map((h) => ({ value: h, label: h }))]} onchange={(x) => ((tg.from = x), x ? (tg.to ||= HOURS[(HOURS.indexOf(x) + 2) % 48]!) : (tg.to = ''))} /></div>
        {#if tg.from}
          <div class="fh-srow"><span class="fh-lbl">{t('trig.to')}</span>
            <Select label={t('trig.to')} value={tg.to} options={HOURS.map((h) => ({ value: h, label: h }))} onchange={(x) => (tg.to = x)} /></div>
        {/if}
        <div class="fh-srow"><span class="fh-lbl">{t('home.does')}</span>
          <Select label={t('home.does')} value={tg.action} options={actionsO} onchange={(x) => (tg.action = x)} /></div>
        {#if tg.action === 'nvr'}
          <div class="fh-srow"><span class="fh-lbl">{t('home.camera')}</span><Select label={t('home.camera')} value={tg.camera} options={[{ value: '', label: t('home.nvrGrid') }, ...app.settings.nvr_cameras.map((id) => ({ value: id, label: nameOf(id) }))]} onchange={(x) => (tg.camera = x)} /></div>
        {/if}
        {#if tg.action === 'chore'}
          <div class="fh-srow"><span class="fh-lbl">{t('home.chore')}</span><Select label={t('home.chore')} value={tg.chore} options={choreO} onchange={(x) => (tg.chore = x)} /></div>
          <div class="fh-srow"><span class="fh-lbl">{t('home.member')}</span><Select label={t('home.member')} value={tg.member} options={memberO} onchange={(x) => (tg.member = x)} /></div>
        {/if}
        <button type="button" class="fh-btn primary" disabled={!tgOk} onclick={addTrigger}>{t('home.add')}</button>
      </div>
    {/if}
  </details>

  {#if moduleOn('nvr')}
  <details class="sec">
    <summary>{t('home.nvr')} ({app.settings.nvr_cameras.length})</summary>
    <p class="hint">{t('home.nvrHint')}</p>
    <div class="fh-srow">
      <span class="fh-lbl">{t('home.nvrFirst')}</span>
      <Select label={t('home.nvrFirst')} value={String(app.settings.nvr_layout)}
        options={[{ value: 'all', label: t('home.nvrAll') }, ...[1, 2, 4, 6, 8].map((n) => ({ value: String(n), label: t('nvr.perScreen', { n }) }))]}
        onchange={(v) => save({ nvr_layout: v === 'all' ? 'all' : (Number(v) as 1 | 2 | 4 | 6 | 8) })} />
    </div>
    {#each cameras as c (c.entity_id)}
      {@const pos = app.settings.nvr_cameras.indexOf(c.entity_id)}
      <div class="fh-srow">
        <span class="fh-lbl">{pos >= 0 ? `${pos + 1}. ${c.name}` : c.name}</span>
        {@render sw(pos >= 0, c.name, () => toggleCamera(c.entity_id))}
      </div>
    {:else}
      <p class="hint">{t('home.noneCameras')}</p>
    {/each}
  </details>
  {/if}

  <details class="sec">
    <summary>{t('home.phones')}</summary>
    <p class="hint">{t('home.phonesHint')}</p>
    {#each src.phones as p (p)}
      <div class="fh-srow">
        <span class="fh-lbl">{phoneLabel(p)}</span>
        {@render sw(app.settings.notify_approvals.includes(p), phoneLabel(p), () => togglePhone(p))}
      </div>
    {:else}
      <p class="hint">{t('home.nonePhones')}</p>
    {/each}
  </details>

  <details class="sec">
    <summary>{t('home.announce')}</summary>
    <div class="fh-srow">
      <span class="fh-lbl">{t('home.announce')}<small>{t('home.announceHint')}</small></span>
      <Select search label={t('home.announce')} value={app.settings.announce_tts ?? ''} onchange={(v) => save({ announce_tts: v || null })}
        options={[{ value: '', label: t('admin.mqttOff') }, ...src.tts.map((x) => ({ value: x.entity_id, label: x.name, sub: x.entity_id }))]} />
    </div>
  </details>

  <details class="sec">
    <summary>{t('home.silent')} ({silent.length})</summary>
    <p class="hint">{t('home.silentHint')}</p>
    <ul class="rows">
      {#each silent as s (s.entity_id)}
        <li class="fh-srow"><span class="fh-lbl">{s.name}<small>{sinceText({ state: 'unavailable', since: s.since } as never) ?? ''}</small></span></li>
      {:else}
        <li class="fh-srow"><span class="fh-lbl">{t('home.silentNone')}</span></li>
      {/each}
    </ul>
  </details>
</div>

<style>
  /* Same as Admin → General (AdminSheet.svelte): collapsible sections, one tappable summary row each. */
  .home-admin {
    padding-bottom: 1.2rem;
  }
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
  .hint {
    margin: 0 0 0.4rem;
    color: var(--ink-soft);
    font-size: var(--fs-xs);
  }
  /* Like General: no rule under the last row of a section (the section border follows). */
  .sec > :global(.fh-srow:last-child),
  .rows > :global(li:last-child) {
    border-bottom: 0;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .fh-lbl small {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* "Add" rows sit indented under the list, like the sub-rows of General. */
  .add {
    display: flex;
    flex-direction: column;
    padding-left: 1.6rem;
  }
  .add > .fh-btn {
    align-self: flex-end;
    margin-top: 0.6rem;
  }
  .armed {
    background: var(--danger);
    color: var(--paper);
  }
</style>
