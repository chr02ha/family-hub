// The accent: a preset (tokens.css `[data-accent]`) or any `#rrggbb` chosen in Settings.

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
