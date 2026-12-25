<script lang="ts">
  // A robot vacuum: state, battery, and the basic commands the device supports.
  import { mdiHomeImportOutline, mdiMapMarkerRadiusOutline, mdiPause, mdiPlay, mdiStop } from '@mdi/js';
  import { dash } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { onDestroy } from 'svelte';
  import { VAC_STATE, can, cleanRooms, vacuum, vacuumSpeed } from '../lib/media';
  import P from './P.svelte';
  import Select from './Select.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { entityId, onclose }: { entityId: string; onclose: () => void } = $props();
  const e = $derived(dash.entities[entityId]);
  const ACTIONS = [
    ['start', mdiPlay, 'vacuum.start'],
    ['pause', mdiPause, 'vacuum.pause'],
    ['stop', mdiStop, 'vacuum.stop'],
    ['return_to_base', mdiHomeImportOutline, 'vacuum.home'],
    ['locate', mdiMapMarkerRadiusOutline, 'vacuum.locate'],
  ] as const;
  // Rooms of the map, the map itself (refreshed every 5 s), suction, consumables, problems.
  let picked = $state<number[]>([]);
  const toggleRoom = (id: number): void => {
    picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
  };
  async function goRooms(): Promise<void> {
    if (await cleanRooms(entityId, picked)) picked = [];
  }
  let tick = $state(Math.floor(Date.now() / 5000));
  const tm = setInterval(() => (tick = Math.floor(Date.now() / 5000)), 5000);
  onDestroy(() => clearInterval(tm));
  const PARTS = ['main_brush', 'side_brush', 'filter', 'mop', 'sensor'] as const;
  const text = $derived(e ? (e.state_text ?? (VAC_STATE[e.state] ? t(VAC_STATE[e.state]!) : e.state)) : '–');
</script>

<SheetFrame label={e?.name ?? entityId} {onclose} editOnly={false}>
  <h2>{e?.name ?? entityId}</h2>
  <p class="st">
    <b>{text}</b>
    {#if e?.battery !== null && e?.battery !== undefined}<span>{`· ${t('vacuum.battery', { n: e.battery })}`}</span>{/if}
    {#if e?.status}<span>{`· ${e.status}`}</span>{/if}
  </p>
  {#if e?.error}<p class="err" role="alert">⚠ {e.error.replace(/_/g, ' ')}</p>{/if}
  <!-- Icons only, one row: compact, and the same signs as on a remote. The name stays for screen readers. -->
  <div class="acts">
    {#each ACTIONS as [a, icon, key] (a)}
      {#if can(e, a)}
        <button type="button" class="fh-btn act" class:primary={a === 'start' && e?.state !== 'cleaning'} onclick={() => vacuum(entityId, a)}
          aria-label={t(key)} title={t(key)}>
          <P d={icon} size="2.2rem" />
        </button>
      {/if}
    {/each}
  </div>

  {#if e?.rooms?.length}
    <p class="fh-label">{t('vacuum.rooms')}</p>
    <div class="fh-picks picks">
      {#each e.rooms as r (r.id)}
        <button type="button" class="fh-btn" class:on={picked.includes(r.id)} aria-pressed={picked.includes(r.id)} onclick={() => toggleRoom(r.id)}>{r.name}</button>
      {/each}
      <button type="button" class="fh-btn primary" disabled={!picked.length} onclick={goRooms}>{t('vacuum.cleanRooms', { n: picked.length })}</button>
    </div>
  {/if}
  {#if can(e, 'fan_speed') && e?.fan_speeds?.length}
    <div class="power">
      <span class="fh-label">{t('vacuum.power')}</span>
      <Select label={t('vacuum.power')} value={e.fan_speed ?? null} options={e.fan_speeds.map((sp) => ({ value: sp, label: sp }))} onchange={(sp) => vacuumSpeed(entityId, sp)} />
    </div>
  {/if}
  {#if e?.parts && Object.keys(e.parts).length}
    <p class="fh-label">{t('vacuum.parts')}</p>
    <ul class="parts">
      {#each PARTS.filter((k) => e.parts?.[k] !== undefined) as k (k)}
        <li class:low={(e.parts?.[k] ?? 100) <= 15}><span>{t(`vacuum.part.${k}`)}</span><b>{e.parts?.[k]}%</b></li>
      {/each}
    </ul>
  {/if}
  {#if e?.map}
    <img class="map" src="./api/camera/{e.map}/snapshot?t={tick}" alt={t('vacuum.map')} />
  {/if}
</SheetFrame>

<style>
  .st {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin: 0 0 1.4rem;
    font-size: var(--fs-md);
  }
  .acts {
    display: flex;
    justify-content: center;
    gap: 0.8rem;
  }
  .power {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 0.8rem;
  }
  .picks {
    justify-content: flex-start;
  }
  .err {
    margin: 0 0 1rem;
    color: var(--danger);
    font-weight: 700;
  }
  .parts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .parts li {
    display: flex;
    justify-content: space-between;
    padding: 0.8rem 1rem;
    border-radius: var(--r-sm);
    background: var(--card);
  }
  .parts li.low b {
    color: var(--danger);
  }
  .map {
    display: block;
    width: 100%;
    max-height: 32rem;
    object-fit: contain;
    margin-top: 1.2rem;
    border-radius: var(--r-md);
    background: var(--card);
  }
  /* Round, as large as the row allows (up to the main-tile size), never under the touch minimum. */
  .act {
    flex: 1 1 0;
    min-width: var(--tap);
    max-width: var(--tap-lg);
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    padding: 0;
    border-radius: 50%;
  }
</style>
