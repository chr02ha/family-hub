// Media player and vacuum helpers shared by tiles and sheets.
// SECURITY: every action goes through /api/control (allowlisted services, bound entities) or the radio preset endpoint.
import { api } from './api';
import { control, dash, showToast, type EntityView } from './dashboard.svelte';
import { app, endKioskSession } from './store.svelte';

export const can = (e: EntityView | undefined, what: string): boolean => !!e?.can?.includes(what);
export const playing = (e: EntityView | undefined): boolean => e?.state === 'playing';
export const artUrl = (e: EntityView | undefined): string | null => (e?.art ? `./api/media/${e.entity_id}/art?v=${e.art}` : null);

export function playPause(id: string): void {
  void control('media_player.media_play_pause', id, {}, (v) => (v.state = v.state === 'playing' ? 'paused' : 'playing'));
}
export const next = (id: string): void => void control('media_player.media_next_track', id);
export const prev = (id: string): void => void control('media_player.media_previous_track', id);

let volTimer: ReturnType<typeof setTimeout> | undefined;
/** Volume 0-100 from a slider: the view moves at once, one call after the finger rests (no flood). */
export function setVolume(id: string, pct: number): void {
  const e = dash.entities[id];
  if (e) e.volume = pct;
  clearTimeout(volTimer);
  volTimer = setTimeout(() => void control('media_player.volume_set', id, { volume_level: Math.round(pct) / 100 }), 350);
}
export const mute = (id: string, on: boolean): void => void control('media_player.volume_mute', id, { is_volume_muted: on }, (v) => (v.muted = on));
export const source = (id: string, s: string): void => void control('media_player.select_source', id, { source: s }, (v) => (v.source = s));
export const power = (id: string, on: boolean): void => void control(on ? 'media_player.turn_on' : 'media_player.turn_off', id, {}, (v) => (v.state = on ? 'on' : 'off'));

export async function radio(id: string, preset: number): Promise<void> {
  try {
    await api('/media/radio', { method: 'POST', body: { entity_id: id, preset } });
  } catch {
    showToast('control.error');
  }
}

export const VAC_STATE: Record<string, string> = { cleaning: 'vacuum.cleaning', docked: 'vacuum.docked', idle: 'vacuum.idle', paused: 'vacuum.paused', returning: 'vacuum.returning', error: 'vacuum.error' };
export function vacuum(id: string, action: 'start' | 'pause' | 'stop' | 'return_to_base' | 'locate'): void {
  const next = { start: 'cleaning', pause: 'paused', stop: 'idle', return_to_base: 'returning', locate: undefined }[action];
  void control(`vacuum.${action}`, id, {}, next ? (v) => (v.state = next) : undefined);
}

export const shuffle = (id: string, on: boolean): void => void control('media_player.shuffle_set', id, { shuffle: on }, (v) => (v.shuffle = on));
export const REPEAT_NEXT: Record<string, string> = { off: 'all', all: 'one', one: 'off' };
export const repeat = (id: string, cur: string | null | undefined): void => {
  const r = REPEAT_NEXT[cur ?? 'off'] ?? 'off';
  void control('media_player.repeat_set', id, { repeat: r }, (v) => (v.repeat = r));
};
export const soundMode = (id: string, m: string): void => void control('media_player.select_sound_mode', id, { sound_mode: m }, (v) => (v.sound_mode = m));
export const effect = (id: string, fx: string): void => void control('light.turn_on', id, { effect: fx }, (v) => ((v.effect = fx), (v.state = 'on')));
export const vacuumSpeed = (id: string, sp: string): void => void control('vacuum.set_fan_speed', id, { fan_speed: sp }, (v) => (v.fan_speed = sp));
export const fanPreset = (id: string, p: string): void => void control('fan.set_preset_mode', id, { preset_mode: p }, (v) => (v.preset = p));
let fanTimer: ReturnType<typeof setTimeout> | undefined;
export function fanPercent(id: string, pct: number): void {
  const e = dash.entities[id];
  if (e) e.percentage = pct;
  clearTimeout(fanTimer);
  fanTimer = setTimeout(() => void control('fan.set_percentage', id, { percentage: Math.round(pct) }), 350);
}
export const selectOption = (id: string, o: string): void => void control('select.select_option', id, { option: o }, (v) => (v.state = o));

async function post(path: string, body: unknown): Promise<boolean> {
  try {
    await api(path, { method: 'POST', body });
    return true;
  } catch {
    showToast('control.error');
    return false;
  }
}
export const join = (id: string, members: string[]): Promise<boolean> => post('/media/join', { entity_id: id, members });
export const announce = (ids: string[], message: string): Promise<boolean> => post('/media/announce', { entity_ids: ids, message });
export const cleanRooms = (id: string, rooms: number[]): Promise<boolean> => post('/vacuum/rooms', { entity_id: id, rooms });
/** Opening needs a parent: without a session the wall asks for the PIN first. Closing never does. */
export function valve(id: string, minutes: number): void {
  const send = (): Promise<boolean> => post('/valve', { entity_id: id, minutes });
  // SECURITY: only a UI shortcut; the server requires the admin session to open.
  if (minutes > 0 && !app.admin) app.pinAction = () => void send().finally(endKioskSession);
  else void send();
}

/** Where the track is now (s), from HA's last measured position and the time since. */
export function positionNow(e: EntityView | undefined, now: number): number | null {
  if (!e || e.position == null) return null;
  const at = e.position_at ? Date.parse(e.position_at) : NaN;
  const run = e.state === 'playing' && Number.isFinite(at) ? (now - at) / 1000 : 0;
  return Math.min(e.duration ?? Infinity, e.position + Math.max(0, run));
}
export const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
