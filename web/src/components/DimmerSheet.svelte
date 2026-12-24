<script lang="ts">
  import { dialog } from '../lib/dialog';
  import { control, dash, displayName } from '../lib/dashboard.svelte';
  import { t } from '../lib/i18n.svelte';
  import { effect } from '../lib/media';

  let { entityId, onclose }: { entityId: string; onclose: () => void } = $props();

  const e = $derived(dash.entities[entityId]);
  const binding = $derived(dash.bindings.find((b) => b.entity_id === entityId));
  let local = $state<number | null>(null);
  const pct = $derived(local ?? (e?.state === 'on' ? (e.brightness_pct ?? 100) : 0));

  async function send(v: number): Promise<void> {
    local = v;
    await control(v === 0 ? 'light.turn_off' : 'light.turn_on', entityId, v === 0 ? {} : { brightness_pct: v }, (x) => {
      x.state = v === 0 ? 'off' : 'on';
      x.brightness_pct = v === 0 ? null : v;
    });
    local = null;
  }

  // Colour bulbs: presets + a hue slider. These are LIGHT colours sent to HA (data), not UI colours,
  // so they are literal RGB values by design (the no-hardcoded-colours rule is about the theme).
  const SWATCHES: Array<[number, number, number]> = [
    [255, 214, 170], [255, 255, 255], [255, 60, 40], [255, 140, 0], [255, 220, 0],
    [60, 220, 90], [0, 200, 220], [40, 90, 255], [150, 70, 255], [255, 80, 180],
  ];
  const css = (c: readonly number[]): string => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  const same = (a: readonly number[] | null | undefined, b: readonly number[]): boolean => !!a && a.every((v, i) => Math.abs(v - b[i]!) <= 2);
  /** Full-saturation colour for a hue in degrees. */
  function hueRgb(h: number): [number, number, number] {
    const f = (n: number): number => {
      const k = (n + h / 60) % 6;
      return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))));
    };
    return [f(5), f(3), f(1)];
  }
  let hue = $state(30);
  let pending = $state<[number, number, number] | null>(null);
  const current = $derived(pending ?? (e?.state === 'on' ? (e.rgb ?? null) : null));

  async function paint(c: [number, number, number]): Promise<void> {
    pending = c;
    await control('light.turn_on', entityId, { rgb_color: c }, (x) => {
      x.state = 'on';
      x.rgb = c;
      if (x.ct) x.ct = { ...x.ct, k: null };
      x.brightness_pct ??= 100;
    });
    pending = null;
  }

  // Warm / cool white: presets across the light's own kelvin range + a warm → cool slider. Sent as color_temp_kelvin
  // (allowlist 1000-12000; the server keeps the range inside it). Swatch colours approximate the light (data, like SWATCHES).
  /** Approximate colour of a white of `k` kelvin (Tanner Helland's fit), for the swatches and the slider only. */
  function kelvinRgb(k: number): [number, number, number] {
    const t = k / 100;
    const cl = (v: number): number => Math.round(Math.max(0, Math.min(255, v)));
    const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
    const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    return [cl(r), cl(g), cl(b)];
  }
  const ct = $derived(e?.ct ?? null);
  const whites = $derived.by((): number[] => {
    if (!ct) return [];
    const step = (ct.max - ct.min) / 4;
    return [0, 1, 2, 3, 4].map((i) => Math.min(ct.max, Math.max(ct.min, Math.round((ct.min + step * i) / 50) * 50)));
  });
  let kelvin = $state<number | null>(null); // the slider while it moves
  let pendingK = $state<number | null>(null);
  const currentK = $derived(pendingK ?? (e?.state === 'on' ? (ct?.k ?? null) : null));
  const sliderK = $derived(kelvin ?? currentK ?? (ct ? Math.round((ct.min + ct.max) / 2) : 4000));
  const nearK = (a: number | null, b: number): boolean => a !== null && Math.abs(a - b) <= 60;
  async function white(k: number): Promise<void> {
    pendingK = k;
    await control('light.turn_on', entityId, { color_temp_kelvin: k }, (x) => {
      x.state = 'on';
      if (x.ct) x.ct = { ...x.ct, k };
      if (x.color) x.rgb = null;
      x.brightness_pct ??= 100;
    });
    pendingK = null;
    kelvin = null;
  }
</script>

<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-modal="true" use:dialog={onclose} aria-label={t('dimmer.title')}>
  <button type="button" class="close" onclick={onclose} aria-label={t('admin.close')}>✕</button>
  <h2>{binding ? displayName(binding) : (e?.name ?? entityId)}</h2>
  <p class="pct">{pct}<small>%</small></p>
  <input
    type="range"
    min="1"
    max="100"
    value={pct || 1}
    aria-label={t('dimmer.title')}
    oninput={(ev) => (local = Number(ev.currentTarget.value))}
    onchange={(ev) => void send(Number(ev.currentTarget.value))}
  />
  <div class="presets">
    {#each [10, 25, 50, 75, 100] as v}
      <button type="button" class:on={pct === v} onclick={() => void send(v)}>{v}%</button>
    {/each}
  </div>
  {#if ct}
    <p class="label">{t('dimmer.white')}</p>
    <div class="swatches">
      {#each whites as k (k)}
        <button type="button" class="swatch" class:picked={nearK(currentK, k)} style:background={css(kelvinRgb(k))} aria-pressed={nearK(currentK, k)}
          aria-label={t('dimmer.whiteValue', { value: k })} onclick={() => void white(k)}></button>
      {/each}
    </div>
    <input
      class="ct"
      type="range"
      min={ct.min}
      max={ct.max}
      step="50"
      value={sliderK}
      aria-label={t('dimmer.whiteSlider')}
      aria-valuetext={t('dimmer.whiteValue', { value: sliderK })}
      oninput={(ev) => (kelvin = Number(ev.currentTarget.value))}
      onchange={(ev) => void white(Number(ev.currentTarget.value))}
      style:--thumb={css(kelvinRgb(sliderK))}
      style:--warm={css(kelvinRgb(ct.min))}
      style:--mid={css(kelvinRgb((ct.min + ct.max) / 2))}
      style:--cool={css(kelvinRgb(ct.max))}
    />
    <p class="ends" aria-hidden="true"><span>{t('dimmer.warm')}</span><span>{t('dimmer.cool')}</span></p>
  {/if}
  {#if e?.color}
    <p class="label">{t('dimmer.color')}</p>
    <div class="swatches">
      {#each SWATCHES as c}
        <button type="button" class="swatch" class:picked={same(current, c)} style:background={css(c)} aria-pressed={same(current, c)}
          aria-label={t('dimmer.colorValue', { value: css(c) })} onclick={() => void paint(c)}></button>
      {/each}
    </div>
    <input
      class="hue"
      type="range"
      min="0"
      max="359"
      value={hue}
      aria-label={t('dimmer.hue')}
      oninput={(ev) => (hue = Number(ev.currentTarget.value))}
      onchange={(ev) => void paint(hueRgb(Number(ev.currentTarget.value)))}
      style:--thumb={css(hueRgb(hue))}
    />
  {/if}
  {#if e?.effects?.length}
    <!-- Effects the light itself lists (WLED...); the server checks the name against the list. -->
    <p class="label">{t('dimmer.effect')}</p>
    <div class="presets fx">
      {#each e.effects as fx (fx)}
        <button type="button" class:on={e.effect === fx && e.state === 'on'} aria-pressed={e.effect === fx && e.state === 'on'} onclick={() => effect(entityId, fx)}>{fx}</button>
      {/each}
    </div>
  {/if}
  <button type="button" class="off" onclick={() => void send(0)}>{t('dimmer.off')}</button>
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
    max-height: calc(100vh - 2rem);
    overflow-y: auto;
    padding: 2.6rem 3rem 2.4rem;
    border-radius: var(--r-lg);
    background: var(--paper);
    box-shadow: var(--shadow);
  }
  .close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    width: var(--tap);
    height: var(--tap);
    border: 0;
    border-radius: 50%;
    background: transparent;
    font-size: var(--fs-md);
  }
  h2 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 400;
    font-size: var(--fs-xl); /* one sheet-title size everywhere */
    line-height: 1.1;
  }
  .pct {
    margin: 0.6rem 0 1.2rem;
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 8rem;
    line-height: 1;
  }
  .pct small {
    font-size: var(--fs-xl);
  }
  input[type='range'] {
    width: 100%;
    height: 5rem;
    appearance: none;
    background: transparent;
  }
  input[type='range']::-webkit-slider-runnable-track {
    height: 1.2rem;
    border-radius: var(--r-sm);
    background: var(--rule);
  }
  input[type='range']::-webkit-slider-thumb {
    appearance: none;
    width: var(--tap-md);
    height: var(--tap-md);
    margin-top: -1.6rem;
    border-radius: 50%;
    background: var(--ink);
    border: 0.4rem solid var(--paper);
    box-shadow: 0 0 0 0.12rem var(--ink);
  }
  input[type='range']::-moz-range-track {
    height: 1.2rem;
    border-radius: var(--r-sm);
    background: var(--rule);
  }
  input[type='range']::-moz-range-thumb {
    width: var(--tap);
    height: var(--tap);
    border-radius: 50%;
    background: var(--ink);
    border: 0.4rem solid var(--paper);
  }
  .presets {
    display: flex;
    gap: 0.7rem;
    margin: 1rem 0;
  }
  .presets button,
  .off {
    min-height: var(--tap-md);
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
    background: transparent;
    font-weight: 700;
    font-size: var(--fs-md);
  }
  .presets button {
    flex: 1;
  }
  .on {
    background: var(--ink) !important;
    border-color: var(--ink) !important;
    color: var(--paper) !important;
  }
  .off {
    width: 100%;
  }
  .label {
    margin: 1.2rem 0 0.6rem;
    font-weight: 700;
    font-size: var(--fs-sm);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }
  .fx {
    flex-wrap: wrap;
    max-height: 18rem;
    overflow-y: auto;
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0.8rem;
  }
  .swatch {
    height: var(--tap-md);
    border: 0.12rem solid var(--rule);
    border-radius: var(--r-sm);
  }
  .swatch.picked {
    box-shadow: 0 0 0 0.25rem var(--paper), 0 0 0 0.5rem var(--ink);
  }
  /* Hue track: the spectrum of light colours (data, see SWATCHES). */
  input.hue::-webkit-slider-runnable-track {
    background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  }
  input.hue::-moz-range-track {
    background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  }
  /* Warm → cool white track: the light's own range (data colours from kelvinRgb). */
  input.ct::-webkit-slider-runnable-track {
    background: linear-gradient(90deg, var(--warm), var(--mid), var(--cool));
  }
  input.ct::-moz-range-track {
    background: linear-gradient(90deg, var(--warm), var(--mid), var(--cool));
  }
  input.ct::-webkit-slider-thumb {
    background: var(--thumb);
  }
  input.ct::-moz-range-thumb {
    background: var(--thumb);
  }
  .ends {
    display: flex;
    justify-content: space-between;
    margin: 0.4rem 0 0;
    font-size: var(--fs-sm);
    color: var(--ink-soft);
  }
  input.hue::-webkit-slider-thumb {
    background: var(--thumb);
  }
  input.hue::-moz-range-thumb {
    background: var(--thumb);
  }
</style>
