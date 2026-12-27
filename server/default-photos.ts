// Built-in pictures for a new install, shown only while the photos folder is empty. Drawn here as plain
// SVG and rendered by sharp (no download, no licence, nothing personal).
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const hills = (sky: [string, string], sun: string, sunX: number, sunY: number, layers: [string, string, string]): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1200">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
<rect width="1920" height="1200" fill="url(#s)"/><circle cx="${sunX}" cy="${sunY}" r="110" fill="${sun}"/>
<path d="M0 760 C320 610 560 640 900 750 S1540 620 1920 700 V1200 H0Z" fill="${layers[0]}"/>
<path d="M0 900 C360 760 700 960 1080 870 S1660 800 1920 880 V1200 H0Z" fill="${layers[1]}"/>
<path d="M0 1040 C420 940 820 1100 1240 1010 S1740 990 1920 1040 V1200 H0Z" fill="${layers[2]}"/></svg>`;

const PICTURES = [
  hills(['#f6c28b', '#fbe6c4'], '#fff4dc', 1420, 420, ['#c9856b', '#9c5f55', '#5e3b3f']), // morning
  hills(['#8fc3e8', '#dcefff'], '#fff7c2', 360, 300, ['#8fbf8a', '#5e9a6b', '#35664c']), // summer
  hills(['#3b3a6b', '#c96f7d'], '#ffd9a0', 1180, 640, ['#6a4a72', '#46335a', '#261f3b']), // evening
  hills(['#0d1b33', '#2c4a70'], '#e8eefc', 1500, 280, ['#24405f', '#19304a', '#0e1e31']), // night
  hills(['#b9d3e6', '#eef5fa'], '#ffffff', 700, 340, ['#e3edf5', '#c3d6e6', '#9db8d0']), // winter
];

/** Renders the pictures into `dir` and returns their paths. */
export async function defaultPhotos(dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const out: string[] = [];
  for (const [i, svg] of PICTURES.entries()) {
    const file = join(dir, `default-${i + 1}.jpg`);
    await sharp(Buffer.from(svg)).jpeg({ quality: 85, mozjpeg: true }).toFile(file);
    out.push(file);
  }
  return out;
}
