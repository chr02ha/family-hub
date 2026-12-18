// Kitchen timer: started from the clock sheet, shown under the clock, rings on this screen only.
// Nothing is sent to the server or stored: a reload forgets it.

export const kitchen = $state({
  /** ms epoch when it ends; null = no timer. */
  endsAt: null as number | null,
  minutes: 0,
  ringing: false,
  /** The timer's own clock: ticks while it runs, so the countdown moves every second (app.now only
   *  changes once a minute). */
  now: Date.now(),
});

let tick: ReturnType<typeof setInterval> | null = null;
let ring: ReturnType<typeof setInterval> | null = null;
let ringStop: ReturnType<typeof setTimeout> | null = null;
let audio: AudioContext | null = null;

function beep(): void {
  try {
    audio ??= new AudioContext();
    const t0 = audio.currentTime;
    for (const [i, f] of [880, 660, 880].entries()) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.3, t0 + i * 0.25 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.25 + 0.22);
      o.connect(g).connect(audio.destination);
      o.start(t0 + i * 0.25);
      o.stop(t0 + i * 0.25 + 0.24);
    }
  } catch {
    /* no audio device: the on-screen notice still shows */
  }
}

export function startTimer(minutes: number): void {
  stopTimer();
  kitchen.minutes = minutes;
  kitchen.endsAt = Date.now() + minutes * 60_000;
  kitchen.now = Date.now();
  // The tap that starts it unlocks audio in Chromium (autoplay policy).
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    /* ignore */
  }
  tick = setInterval(() => {
    kitchen.now = Date.now();
    if (kitchen.endsAt !== null && Date.now() >= kitchen.endsAt) {
      if (tick) clearInterval(tick);
      tick = null;
      kitchen.endsAt = null;
      kitchen.ringing = true;
      beep();
      ring = setInterval(beep, 2000);
      ringStop = setTimeout(silence, 60_000); // rings for a minute at most
    }
  }, 250);
}

export function silence(): void {
  kitchen.ringing = false;
  if (ring) clearInterval(ring);
  if (ringStop) clearTimeout(ringStop);
  ring = null;
  ringStop = null;
}

export function stopTimer(): void {
  if (tick) clearInterval(tick);
  tick = null;
  kitchen.endsAt = null;
  silence();
}

export function left(now: number = kitchen.now): string {
  if (kitchen.endsAt === null) return '';
  const s = Math.max(0, Math.ceil((kitchen.endsAt - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
