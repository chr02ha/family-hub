// Short text for an entity on a floor plan or in the icon row: a sensor value with its unit, a climate
// attribute, or the on/off state. Numbers go through Intl in the family's language.
import type { EntityView } from './dashboard.svelte';
import { formatNumber, t } from './i18n.svelte';

const num = (v: number | null | undefined, unit = ''): string => (v === null || v === undefined ? '–' : `${formatNumber(v)}${unit}`);

/** "not answering for 3 h" for an entity that does not answer, null when it does. */
export function sinceText(e: EntityView | undefined, now = Date.now()): string | null {
  if (!e || (e.state !== 'unavailable' && e.state !== 'unknown')) return null;
  const at = e.since ? Date.parse(e.since) : NaN;
  if (!Number.isFinite(at)) return t('device.unavailable');
  const min = Math.max(0, Math.round((now - at) / 60_000));
  const span = min < 60 ? t('time.min', { n: min }) : min < 48 * 60 ? t('time.h', { n: Math.round(min / 60) }) : t('time.d', { n: Math.round(min / 1440) });
  return t('device.silentFor', { span });
}

/** "in 25 min" / "3 h ago" for a timestamp sensor. */
export function relativeText(iso: string, now = Date.now()): string | null {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const min = Math.round((at - now) / 60_000);
  const a = Math.abs(min);
  const span = a < 60 ? t('time.min', { n: a }) : a < 48 * 60 ? t('time.h', { n: Math.round(a / 60) }) : t('time.d', { n: Math.round(a / 1440) });
  return min >= 0 ? t('time.in', { span }) : t('time.ago', { span });
}

/** A raw state word tidied for the wall when HA has no translation: "program_running" -> "Program running". */
const tidy = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : s);

/** US EPA AQI bands -> a word for the wall (good / moderate / unhealthy for sensitive / unhealthy / very / hazardous). */
export function aqiBand(v: number): number {
  return v <= 50 ? 0 : v <= 100 ? 1 : v <= 150 ? 2 : v <= 200 ? 3 : v <= 300 ? 4 : 5;
}

/** A closing valve may still let water through, so it does not count as closed. */
export const valveRunning = (e: EntityView | undefined): boolean => e?.state === 'open' || e?.state === 'opening' || e?.state === 'closing';

/** What a valve is doing; never "Closed" unless Home Assistant says it is. */
export function valveText(e: EntityView | undefined): string {
  if (!e || e.state === 'unavailable' || e.state === 'unknown') return t('device.unavailable');
  if (e.state === 'closing') return t('valve.closing');
  return valveRunning(e) ? t('valve.open') : t('valve.closed');
}

export function entityText(e: EntityView | undefined, attribute: string | null = null): string {
  if (!e) return '–';
  if (e.state === 'unavailable' || e.state === 'unknown') return '–';
  if (e.state_text) return e.state_text;
  if (e.kind === 'climate') {
    if (attribute === 'hvac_action') {
      const key = e.hvac_action ? `climate.${e.hvac_action}` : e.state === 'off' ? 'climate.off' : '';
      const label = key ? t(key) : '';
      return label === key ? (e.hvac_action ?? '') : label;
    }
    if (attribute === 'temperature') return num(e.target_temp, '°');
    return num(e.current_temp, '°');
  }
  if (e.kind === 'sensor') {
    if (e.device_class === 'timestamp') return relativeText(e.state) ?? e.state;
    if (e.device_class === 'enum') return tidy(e.state);
    if (e.device_class === 'aqi' && Number.isFinite(Number(e.state))) return `${formatNumber(Number(e.state))} · ${t(`air.band.${aqiBand(Number(e.state))}`)}`;
    const n = Number(e.state);
    const unit = e.unit ? (e.unit === '°C' || e.unit === '°F' || e.unit === '%' ? e.unit : ` ${e.unit}`) : '';
    return Number.isFinite(n) && e.state.trim() !== '' ? `${formatNumber(n)}${unit}` : e.state;
  }
  if (e.kind === 'scene' || e.kind === 'script') return e.name;
  if (e.kind === 'valve') return valveText(e);
  if (e.kind === 'vacuum') {
    const key = `vacuum.${e.state}`;
    const w = t(key);
    return `${w === key ? e.state : w}${e.battery !== null && e.battery !== undefined ? ` · ${e.battery}%` : ''}`;
  }
  if (e.kind === 'camera') return t('camera.kind');
  if (e.kind === 'binary_sensor') {
    // HA's own words when it has none translated: open / closed, detected / clear, else on / off.
    const on = e.state === 'on';
    if (['door', 'window', 'opening', 'garage_door'].includes(e.device_class ?? '')) return t(on ? 'hist.open' : 'hist.closed');
    if (['motion', 'occupancy', 'presence'].includes(e.device_class ?? '')) return t(on ? 'hist.detected' : 'hist.clear');
  }
  return e.state === 'off' ? t('device.off') : e.state === 'on' ? t('device.on') : tidy(e.state);
}

/** Icon for a climate `hvac_action` label on a floor plan: a word ("Heating", "Idle") is wider than the
 *  room HA dashboards leave for it and would run into the temperature next to it. The word stays in the aria-label. */
export function hvacIcon(e: EntityView | undefined, attribute: string | null): string | null {
  if (attribute !== 'hvac_action' || e?.kind !== 'climate') return null;
  if (e.state === 'unavailable' || e.state === 'unknown') return null;
  const a = e.hvac_action ?? (e.state === 'off' ? 'off' : null);
  if (a === 'heating' || a === 'preheating') return 'fire';
  if (a === 'cooling') return 'snowflake';
  if (a === 'drying') return 'water-percent';
  if (a === 'fan') return 'fan';
  return 'thermostat'; // idle / off: shown dimmed (.idle)
}
