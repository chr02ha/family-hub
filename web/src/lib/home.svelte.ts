// Home features on the wall: which extra blocks exist, wall actions
// from physical buttons, cameras brought up by their sensor. Settings come from app.settings (server/home-config.ts).
import { openDevice } from './devicesheet.svelte';
import { app } from './store.svelte';

export const homeData = $state({ wallSeq: 0, wallAction: '' as string, wallCamera: null as string | null });

export const HOME_EXTRA = ['home.energy', 'home.car'] as const;

/** An extra block exists once it is configured (Admin → Home). */
export function extraOn(id: string): boolean {
  const s = app.settings;
  if (id === 'home.energy') return Object.values(s.energy ?? {}).some(Boolean);
  if (id === 'home.car') return Object.values(s.car ?? {}).some(Boolean);
  return true;
}

/** A physical button asked the wall for something (photo frame, next page, the cameras / one camera). */
export function wallAction(action: string, camera: string | null = null): void {
  if (app.actor !== 'direct') return;
  homeData.wallAction = action;
  homeData.wallCamera = camera;
  homeData.wallSeq++;
}

/** Start the photo frame now (the photo widget's tap; any screen). */
export function openFrame(): void {
  if (!app.settings.frame_enabled) return;
  homeData.wallAction = 'frame';
  homeData.wallCamera = null;
  homeData.wallSeq++;
}

/** A camera's sensor fired: show it over the screen on the wall. */
export function cameraAlert(entityId: string): void {
  if (app.actor !== 'direct' || app.editing) return;
  openDevice(entityId, true);
}
