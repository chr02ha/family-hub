// The accent: a preset (tokens.css `[data-accent]`) or any `#rrggbb` chosen in Settings.

/** The presets offered in Settings; the free colour picker covers the rest. */
export const OFFERED_ACCENTS = ['amber', 'orange', 'coral'] as const;
/** Presets no longer offered but still valid in stored settings and backups: the picker shows them as chosen. */
const OLD_PRESETS: Record<string, string> = { pink: '#ec5f9e', violet: '#7b5cf0', blue: '#3d8bfd', teal: '#19b3a6', green: '#4cbf55' };
/** The colour the picker shows as chosen, or null when one of the offered presets is. */
export const pickedColor = (v: string): string | null => (isCustomAccent(v) ? v : (OLD_PRESETS[v] ?? null));

export const isCustomAccent = (v: string): boolean => /^#[0-9a-f]{6}$/i.test(v);

/** Black or white, whichever reads better on the colour (always at least 4.5:1). */
export function inkOn(hex: string): '#000000' | '#ffffff' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? '#000000' : '#ffffff';
}

export function applyAccent(el: HTMLElement, accent: string): void {
  const custom = isCustomAccent(accent);
  el.dataset.accent = custom ? 'custom' : accent;
  for (const [name, value] of [['--lit', accent], ['--accent', accent], ['--on-lit', custom ? inkOn(accent) : '']] as const) {
    if (custom) el.style.setProperty(name, value);
    else el.style.removeProperty(name);
  }
}
