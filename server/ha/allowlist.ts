// SECURITY: the browser never talks to Home Assistant. The backend holds ONE token that HA
// cannot scope, so the only thing standing between a compromised page and your whole house is
// this fixed table. Anything not listed here (or with unknown data keys / out-of-range values)
// is refused server-side. Extend deliberately, one service at a time.
export type CallCheck =
  | { ok: true; domain: string; service: string; entityId: string; data: Record<string, unknown> }
  | { ok: false; error: string };

type Validator = (v: unknown) => boolean;
interface Rule {
  entityDomain: string;
  data: Record<string, Validator>;
}

const int = (min: number, max: number): Validator => (v) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const num = (min: number, max: number): Validator => (v) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

// Exactly [r, g, b], integers 0-255 (HA's own rgb_color format). Other colour keys stay refused.
const str = (max: number): Validator => (v) => typeof v === 'string' && v.length >= 1 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const bool: Validator = (v) => typeof v === 'boolean';
const rgb: Validator = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => int(0, 255)(x));

const RULES: Record<string, Rule> = {
  'light.turn_on': {
    entityDomain: 'light',
    // SECURITY: rgb_color added deliberately: a colour is as harmless as a
    // brightness and goes only to lights the family bound; strict shape checked by `rgb`.
    data: { brightness_pct: int(0, 100), color_temp_kelvin: int(1000, 12000), rgb_color: rgb, effect: str(60) },
  },
  'light.turn_off': { entityDomain: 'light', data: {} },
  'light.toggle': { entityDomain: 'light', data: {} },
  'switch.turn_on': { entityDomain: 'switch', data: {} },
  'switch.turn_off': { entityDomain: 'switch', data: {} },
  'switch.toggle': { entityDomain: 'switch', data: {} },
  'climate.set_temperature': { entityDomain: 'climate', data: { temperature: num(5, 35) } },
  'scene.turn_on': { entityDomain: 'scene', data: {} },
  // SECURITY: media players added deliberately: on/off only,
  // no data at all (no volume, source or media URLs), so a page can never make a speaker play something.
  'media_player.turn_on': { entityDomain: 'media_player', data: {} },
  'media_player.turn_off': { entityDomain: 'media_player', data: {} },
  'media_player.toggle': { entityDomain: 'media_player', data: {} },
  // SECURITY: playback controls, volume and source added deliberately. A source must also
  // be one of the device's own source_list entries (checked in /api/control against the live state). Arbitrary media
  // URLs stay out: radio stations play only from the parent-made preset list (POST /api/media/radio, never a URL from
  // the browser).
  'media_player.media_play_pause': { entityDomain: 'media_player', data: {} },
  'media_player.media_play': { entityDomain: 'media_player', data: {} },
  'media_player.media_pause': { entityDomain: 'media_player', data: {} },
  'media_player.media_next_track': { entityDomain: 'media_player', data: {} },
  'media_player.media_previous_track': { entityDomain: 'media_player', data: {} },
  'media_player.volume_set': { entityDomain: 'media_player', data: { volume_level: num(0, 1) } },
  'media_player.volume_mute': { entityDomain: 'media_player', data: { is_volume_muted: (v) => typeof v === 'boolean' } },
  'media_player.select_source': { entityDomain: 'media_player', data: { source: (v) => typeof v === 'string' && v.length >= 1 && v.length <= 100 } },
  // SECURITY: robot vacuums, basic commands only, no data (no rooms, no fan speed).
  'vacuum.start': { entityDomain: 'vacuum', data: {} },
  'vacuum.pause': { entityDomain: 'vacuum', data: {} },
  'vacuum.stop': { entityDomain: 'vacuum', data: {} },
  'vacuum.return_to_base': { entityDomain: 'vacuum', data: {} },
  'vacuum.locate': { entityDomain: 'vacuum', data: {} },
  // SECURITY: more of what the family already bound. String values that pick
  // from a device's own list (effect, sound mode, fan speed, preset, select option, shuffle/repeat) are checked here for
  // shape and in http.ts against the entity's own list, so no free text reaches an integration.
  'vacuum.set_fan_speed': { entityDomain: 'vacuum', data: { fan_speed: str(40) } },
  'media_player.shuffle_set': { entityDomain: 'media_player', data: { shuffle: bool } },
  'media_player.repeat_set': { entityDomain: 'media_player', data: { repeat: (v) => v === 'off' || v === 'all' || v === 'one' } },
  'media_player.select_sound_mode': { entityDomain: 'media_player', data: { sound_mode: str(60) } },
  // Scripts the family bound run without data.
  'script.turn_on': { entityDomain: 'script', data: {} },
  // Air purifier / fans: on/off, speed 0-100, a preset from the device's list.
  'fan.turn_on': { entityDomain: 'fan', data: {} },
  'fan.turn_off': { entityDomain: 'fan', data: {} },
  'fan.toggle': { entityDomain: 'fan', data: {} },
  'fan.set_percentage': { entityDomain: 'fan', data: { percentage: int(0, 100) } },
  'fan.set_preset_mode': { entityDomain: 'fan', data: { preset_mode: str(40) } },
  // Camera night vision: only selects linked to a bound camera (checked in http.ts), only an option it lists.
  'select.select_option': { entityDomain: 'select', data: { option: str(60) } },
};

const ENTITY_RE = /^[a-z_]+\.[a-z0-9_]+$/;

export function checkServiceCall(input: unknown): CallCheck {
  if (typeof input !== 'object' || input === null) return { ok: false, error: 'invalid_body' };
  const { service, entity_id: entityId, data = {} } = input as Record<string, unknown>;
  if (typeof service !== 'string' || !(service in RULES)) return { ok: false, error: 'service_not_allowed' };
  const rule = RULES[service]!;
  if (typeof entityId !== 'string' || !ENTITY_RE.test(entityId)) return { ok: false, error: 'invalid_entity' };
  if (!entityId.startsWith(`${rule.entityDomain}.`)) return { ok: false, error: 'entity_domain_mismatch' };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { ok: false, error: 'invalid_data' };
  for (const [k, v] of Object.entries(data)) {
    const validator = rule.data[k];
    if (!validator) return { ok: false, error: `data_key_not_allowed_${k}` };
    if (!validator(v)) return { ok: false, error: `data_value_invalid_${k}` };
  }
  const [domain, svc] = service.split('.') as [string, string];
  return { ok: true, domain, service: svc, entityId, data: data as Record<string, unknown> };
}

// SECURITY: events the backend may fire on the HA bus (for the family's own automations).
// Fixed names, flat payloads of short strings/numbers only; browsers can never choose either.
export const ALLOWED_EVENTS = ['family_hub_chore_completed', 'family_hub_reward_redeemed', 'family_hub_reward_reached'] as const;

export function checkEvent(type: string, data: Record<string, unknown>): boolean {
  if (!(ALLOWED_EVENTS as readonly string[]).includes(type)) return false;
  const entries = Object.entries(data);
  if (entries.length > 12) return false;
  return entries.every(([k, v]) => /^[a-z_]{1,32}$/.test(k) && ((typeof v === 'string' && v.length <= 80) || (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean'));
}
