// One place that opens the media / vacuum / camera / fan / valve sheets, whatever was tapped (widget tile, icon row,
// floor plan). `alert`: a camera brought over the screen by its sensor (closes by itself after a minute).
export const devSheet = $state({ id: null as string | null, alert: false });

export const SHEET_KINDS: readonly string[] = ['media_player', 'vacuum', 'camera', 'fan', 'valve'];

export function openDevice(entityId: string, alert = false): void {
  devSheet.id = entityId;
  devSheet.alert = alert;
}
export function closeDevice(): void {
  devSheet.id = null;
  devSheet.alert = false;
}
