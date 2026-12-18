<script lang="ts">
  // A media player: what is playing, playback, volume, mute, source (from the device's own list),
  // the parent-made radio presets and power. Opened from a tile, an icon or a floor plan.
  import { mdiBullhornOutline, mdiPause, mdiPlay, mdiPower, mdiRadio, mdiRepeat, mdiRepeatOff, mdiRepeatOnce, mdiShuffleVariant, mdiSkipNext, mdiSkipPrevious, mdiSpeakerMultiple, mdiVolumeHigh, mdiVolumeOff } from '@mdi/js';
  import { onDestroy } from 'svelte';
  import { dash, displayName } from '../lib/dashboard.svelte';
  import { canType } from '../lib/keyboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { announce, artUrl, can, join, mmss, mute, next, playPause, playing, positionNow, power, prev, radio, repeat, setVolume, shuffle, soundMode, source } from '../lib/media';
  import { app } from '../lib/store.svelte';
  import P from './P.svelte';
  import SheetFrame from './SheetFrame.svelte';

  let { entityId, onclose }: { entityId: string; onclose: () => void } = $props();
  const e = $derived(dash.entities[entityId]);
  const off = $derived(!e || ['off', 'standby', 'unavailable', 'unknown'].includes(e.state));
  const art = $derived(artUrl(e));
  // Progress: HA reports the position now and then; the bar moves on by itself while playing.
  let now = $state(Date.now());
  const tickT = setInterval(() => (now = Date.now()), 1000);
  onDestroy(() => clearInterval(tickT));
  const pos = $derived(positionNow(e, now));
  // Other bound speakers that can play together with this one.
  const others = $derived(dash.bindings.filter((b, i, all) => b.kind === 'media_player' && b.entity_id !== entityId && all.findIndex((x) => x.entity_id === b.entity_id) === i && can(dash.entities[b.entity_id], 'group')));
  const inGroup = (id: string): boolean => !!e?.group?.includes(id);
  function toggleGroup(id: string): void {
    const cur = (e?.group ?? []).filter((x) => x !== entityId);
    void join(entityId, inGroup(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }
  let message = $state('');
  let sent = $state(false);
  async function speak(): Promise<void> {
    if (!message.trim()) return;
    if (await announce([entityId], message.trim())) {
      message = '';
      sent = true;
      setTimeout(() => (sent = false), 2500);
    }
  }
</script>

<SheetFrame label={e?.name ?? entityId} {onclose} editOnly={false}>
  <h2>{e?.name ?? entityId}</h2>
  <div class="now">
    {#if art}<img class="art" src={art} alt="" />{:else}<div class="art none" aria-hidden="true"><P d={mdiRadio} size="3.4rem" /></div>{/if}
    <div class="what">
      <p class="title">{e?.playing ?? (off ? t('device.off') : t(`media.state.${e?.state}`))}</p>
      {#if e?.source}<p class="src">{e.source}</p>{/if}
    </div>
  </div>

  {#if !off}
    <div class="transport" role="group" aria-label={t('media.controls')}>
      {#if can(e, 'prev')}<button type="button" class="round" onclick={() => prev(entityId)} aria-label={t('media.prev')}><P d={mdiSkipPrevious} size="2.4rem" /></button>{/if}
      {#if can(e, 'pause') || can(e, 'play')}
        <button type="button" class="round big" onclick={() => playPause(entityId)} aria-label={playing(e) ? t('media.pause') : t('media.play')}><P d={playing(e) ? mdiPause : mdiPlay} size="3rem" /></button>
      {/if}
      {#if can(e, 'next')}<button type="button" class="round" onclick={() => next(entityId)} aria-label={t('media.next')}><P d={mdiSkipNext} size="2.4rem" /></button>{/if}
    </div>
    {#if pos !== null && e?.duration}
      <div class="prog" aria-label={t('media.position', { at: mmss(pos), of: mmss(e.duration) })}>
        <span>{mmss(pos)}</span><div class="bar"><div style:width="{Math.min(100, (pos / e.duration) * 100)}%"></div></div><span>{mmss(e.duration)}</span>
      </div>
    {/if}
    {#if can(e, 'shuffle') || can(e, 'repeat')}
      <div class="modes">
        {#if can(e, 'shuffle')}
          <button type="button" class="round sm" aria-pressed={!!e?.shuffle} onclick={() => shuffle(entityId, !e?.shuffle)} aria-label={t('media.shuffle')}><P d={mdiShuffleVariant} size="2rem" /></button>
        {/if}
        {#if can(e, 'repeat')}
          <button type="button" class="round sm" aria-pressed={!!e?.repeat && e.repeat !== 'off'} onclick={() => repeat(entityId, e?.repeat)} aria-label={t(`media.repeat.${e?.repeat ?? 'off'}`)}>
            <P d={e?.repeat === 'one' ? mdiRepeatOnce : e?.repeat === 'all' ? mdiRepeat : mdiRepeatOff} size="2rem" />
          </button>
        {/if}
      </div>
    {/if}
    {#if can(e, 'volume') && e?.volume !== null && e?.volume !== undefined}
      <div class="vol">
        {#if can(e, 'mute')}
          <button type="button" class="round" aria-pressed={!!e.muted} onclick={() => mute(entityId, !e.muted)} aria-label={e.muted ? t('media.unmute') : t('media.mute')}>
            <P d={e.muted ? mdiVolumeOff : mdiVolumeHigh} size="2.2rem" />
          </button>
        {/if}
        <input type="range" min="0" max="100" step="1" value={e.volume} aria-label={t('media.volume')} data-noswipe
          oninput={(ev) => setVolume(entityId, Number((ev.currentTarget as HTMLInputElement).value))} />
        <output>{e.volume}%</output>
      </div>
    {/if}
  {/if}

  {#if can(e, 'source') && e?.sources?.length}
    <p class="fh-label">{t('media.source')}</p>
    <div class="fh-picks picks">
      {#each e.sources as s (s)}
        <button type="button" class="fh-btn" class:on={e.source === s} aria-pressed={e.source === s} onclick={() => source(entityId, s)}>{s}</button>
      {/each}
    </div>
  {/if}

  {#if can(e, 'sound_mode') && e?.sound_modes?.length}
    <p class="fh-label">{t('media.soundMode')}</p>
    <div class="fh-picks picks">
      {#each e.sound_modes as m (m)}
        <button type="button" class="fh-btn" class:on={e.sound_mode === m} aria-pressed={e.sound_mode === m} onclick={() => soundMode(entityId, m)}>{m}</button>
      {/each}
    </div>
  {/if}

  {#if can(e, 'group') && others.length}
    <p class="fh-label">{t('media.together')}</p>
    <div class="fh-picks picks">
      {#each others as b (b.entity_id)}
        <button type="button" class="fh-btn" class:on={inGroup(b.entity_id)} aria-pressed={inGroup(b.entity_id)} onclick={() => toggleGroup(b.entity_id)}><P d={mdiSpeakerMultiple} size="1.6rem" /> {displayName(b)}</button>
      {/each}
    </div>
  {/if}

  {#if app.settings.announce_tts && canType()}
    <p class="fh-label">{t('media.announce')}</p>
    <div class="say">
      <input class="fh-input" bind:value={message} maxlength="150" placeholder={t('media.announceHint')} aria-label={t('media.announce')} />
      <button type="button" class="fh-btn primary" onclick={speak} disabled={!message.trim()}><P d={mdiBullhornOutline} size="1.6rem" /> {sent ? t('media.announced') : t('media.say')}</button>
    </div>
  {/if}

  {#if can(e, 'play_media') && app.settings.radio_presets.length}
    <p class="fh-label">{t('media.radio')}</p>
    <div class="fh-picks picks">
      {#each app.settings.radio_presets as r, i (i)}
        <button type="button" class="fh-btn" onclick={() => radio(entityId, i)} aria-label={t('media.radioPlay', { name: r.name })}><P d={mdiRadio} size="1.6rem" /> {r.name}</button>
      {/each}
    </div>
  {/if}

  {#if can(e, 'on') || can(e, 'off')}
    <div class="fh-row foot">
      <button type="button" class="fh-btn" onclick={() => power(entityId, off)}><P d={mdiPower} size="1.6rem" /> {off ? t('media.turnOn') : t('media.turnOff')}</button>
    </div>
  {/if}
</SheetFrame>

<style>
  .now {
    display: flex;
    gap: 1.4rem;
    align-items: center;
    margin-bottom: 1.2rem;
  }
  .art {
    width: 8rem;
    height: 8rem;
    flex: none;
    border-radius: var(--r-md);
    object-fit: cover;
    background: var(--card);
  }
  .art.none {
    display: grid;
    place-items: center;
    color: var(--ink-soft);
  }
  .title {
    margin: 0;
    font-size: var(--fs-lg);
    font-weight: 700;
  }
  .src {
    margin: 0.3rem 0 0;
    color: var(--ink-soft);
  }
  .transport {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 1.6rem;
    margin: 0.6rem 0 1rem;
  }
  .round {
    width: var(--tap-lg);
    height: var(--tap-lg);
    display: grid;
    place-items: center;
    padding: 0;
    border: 0.12rem solid var(--rule);
    border-radius: 50%;
    background: var(--paper);
    color: var(--ink);
  }
  .round.big {
    width: 6.4rem;
    height: 6.4rem;
    background: var(--ink);
    color: var(--paper);
  }
  .round[aria-pressed='true'] {
    background: var(--lit);
    color: var(--on-lit);
  }
  .vol {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .vol input {
    flex: 1;
    height: var(--tap-md);
    accent-color: var(--ink);
  }
  .vol output {
    min-width: 4rem;
    font-family: var(--font-display);
    font-size: var(--fs-lg);
    font-weight: 700;
  }
  .picks {
    justify-content: flex-start;
  }
  .picks .fh-btn,
  .foot .fh-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  .foot {
    margin-top: 1.4rem;
  }
  .prog {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 1rem;
    align-items: center;
    margin: 0 0 1rem;
    font-size: var(--fs-sm);
    color: var(--ink-soft);
  }
  .prog .bar {
    height: 0.6rem;
    border-radius: 0.3rem;
    background: var(--rule);
    overflow: hidden;
  }
  .prog .bar div {
    height: 100%;
    background: var(--ink);
  }
  .modes {
    display: flex;
    justify-content: center;
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .round.sm {
    width: var(--tap-md);
    height: var(--tap-md);
  }
  .say {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.8rem;
  }
  .say .fh-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
</style>
