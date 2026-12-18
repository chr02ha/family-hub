// The history sheet of one entity (long press, or a tap on something that has nothing else to do on a tap).
import { dash } from './dashboard.svelte';
import { app } from './store.svelte';

/** What has a history worth showing: values and on / off things (thermostats, players, vacuums and cameras have
 *  their own sheets, and their state word is not what the family wants to look back at). */
const KINDS = ['sensor', 'binary_sensor', 'light', 'switch', 'fan', 'valve'];
export const hasHistory = (entityId: string): boolean => KINDS.includes(dash.entities[entityId]?.kind ?? '');

/** `hint`: opened by a plain tap, so the sheet may tell (once) that a long press does it on everything. */
export const moreInfo = $state({ id: null as string | null, hint: false });

export function openHistory(entityId: string, byTap = true): void {
  moreInfo.id = entityId;
  moreInfo.hint = byTap;
}
export function closeHistory(): void {
  moreInfo.id = null;
}
/** For `use:longpress`: the history of `entityId`, off in edit mode (a tap edits there). */
export const holdFor = (entityId: string | null | undefined): (() => void) | null =>
  app.editing || !entityId || !hasHistory(entityId) ? null : () => openHistory(entityId, false);
