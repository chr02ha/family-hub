<script lang="ts">
  // Home page blocks (free grid): one instance per block, chosen by `part`.
  //  group = one device widget (`groupId`, GroupBlock: devices, scenes, thermostats, values, charts)
  //  plan  = one floor plan (`planId`)
  import { openDevice, SHEET_KINDS } from '../lib/devicesheet.svelte';
  import { dash, tapToggle, type Plan, type PlanItem } from '../lib/dashboard.svelte';
  import ClimateSheet from './ClimateSheet.svelte';
  import GroupBlock from './GroupBlock.svelte';
  import PlanItemSheet from './PlanItemSheet.svelte';
  import PlanView from './PlanView.svelte';
  import PlanFull from './PlanFull.svelte';

  let {
    ondim,
    part = 'group',
    planId = null,
    groupId = null,
  }: { ondim: (entityId: string) => void; onadmin?: () => void; part?: string; planId?: number | null; groupId?: number | null } = $props();

  const plan = $derived(dash.plans.find((p) => p.id === planId) ?? null);
  const group = $derived(dash.groups.find((g) => g.id === groupId) ?? null);

  let climateId = $state<string | null>(null);
  let fullPlan = $state<number | null>(null);
  let editItem = $state<{ plan: Plan; item: PlanItem | null } | null>(null);
  /** HA "more info": dimmer for dimmable lights, thermostat sheet for climate, otherwise a toggle. */
  function more(id: string): void {
    const e = dash.entities[id];
    if (e?.kind === 'light' && e.dimmable) ondim(id);
    else if (e?.kind === 'climate') climateId = id;
    else if (SHEET_KINDS.includes(dash.entities[id]?.kind ?? '')) openDevice(id);
    else tapToggle(id);
  }
</script>

{#if part === 'group' && group}
  <GroupBlock {group} {ondim} />
{:else if part === 'plan' && plan}
  <div class="planbox"><PlanView {plan} onmore={more} onitem={(p, item) => (editItem = { plan: p, item })} onexpand={() => (fullPlan = plan.id)} /></div>
{/if}
{#if fullPlan !== null}<PlanFull planId={fullPlan} onclose={() => (fullPlan = null)} onmore={more} />{/if}
{#if climateId}<ClimateSheet entityId={climateId} onclose={() => (climateId = null)} />{/if}
{#if editItem}<PlanItemSheet plan={editItem.plan} item={editItem.item} onclose={() => (editItem = null)} />{/if}

<style>
  .planbox {
    height: 100%;
  }
  /* Phones (< 768 px, Ingress): blocks follow each other (GridStage); a plan needs a height of its own. */
  @media (max-width: 767px), (pointer: coarse) and (max-height: 599px), (orientation: portrait) and (max-width: 1100px) {
    .planbox {
      height: auto;
    }
  }
</style>
