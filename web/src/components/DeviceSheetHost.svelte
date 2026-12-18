<script lang="ts">
  // Shows the sheet of whatever media player / vacuum / camera / fan / valve was tapped (lib/devicesheet.svelte.ts).
  import { closeDevice, devSheet } from '../lib/devicesheet.svelte';
  import CameraFull from './CameraFull.svelte';
  import MediaSheet from './MediaSheet.svelte';
  import MiscSheet from './MiscSheet.svelte';
  import VacuumSheet from './VacuumSheet.svelte';

  const domain = $derived(devSheet.id?.split('.')[0] ?? '');
</script>

{#if devSheet.id}
  {#key devSheet.id}
    {#if domain === 'media_player'}<MediaSheet entityId={devSheet.id} onclose={closeDevice} />
    {:else if domain === 'vacuum'}<VacuumSheet entityId={devSheet.id} onclose={closeDevice} />
    {:else if domain === 'camera'}<CameraFull entityId={devSheet.id} onclose={closeDevice} alert={devSheet.alert} />
    {:else if domain === 'fan' || domain === 'valve'}<MiscSheet entityId={devSheet.id} onclose={closeDevice} />{/if}
  {/key}
{/if}
