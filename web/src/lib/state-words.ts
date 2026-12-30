// Home Assistant's state words as the family reads them (Admin lists and pickers). An unknown word is shown as is.
import { t } from './i18n.svelte';

const WORDS: Record<string, string> = {
  on: 'trig.on',
  off: 'trig.off',
  open: 'state.open',
  closed: 'state.closed',
  locked: 'state.locked',
  unlocked: 'state.unlocked',
  heat: 'state.heat',
  unavailable: 'device.unavailable',
};
export const stateWord = (v: string): string => (Object.hasOwn(WORDS, v) ? t(WORDS[v]!) : v);

const PRESSES: Record<string, string> = {
  single: 'press.single', click: 'press.single', press: 'press.single', pressed: 'press.single',
  double: 'press.double', double_click: 'press.double',
  triple: 'press.triple',
  long: 'press.long', long_press: 'press.long', hold: 'press.long',
};
/** An event type of a physical button ("long_press") in words. */
export function pressWord(type: string): string {
  if (Object.hasOwn(PRESSES, type)) return t(PRESSES[type]!);
  const s = type.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** An id is added only to tell two entries with the same name apart. */
export const twinId = (all: Array<{ entity_id: string; name: string }>, e: { entity_id: string; name: string }): string | undefined =>
  all.some((x) => x.name === e.name && x.entity_id !== e.entity_id) ? e.entity_id : undefined;
