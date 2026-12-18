// Dev / test only: draws a set of original abstract "landscape" photos (sky gradient, sun or moon, layered hills) so the
// photo frame can be tried without real family photos. Landscape and portrait sizes, JPEG / PNG / WebP, one subfolder.
// Usage: node --experimental-strip-types dev/make-photos.ts [dir=.dev/photos]
// COMPLIANCE: no people, no personal data; generated locally, never uploaded.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const dir = process.argv[2] ?? '.dev/photos';
const SCENES: Array<{ sky: [string, string]; sun: string; hills: string[]; night?: boolean }> = [
  { sky: ['#f9d29d', '#f6a6a1'], sun: '#fff3c4', hills: ['#c46a5a', '#8f4a55', '#5a3350'] },
  { sky: ['#9ad0f5', '#e3f4ff'], sun: '#fff7d6', hills: ['#7fbf7f', '#4f9a5f', '#2f6f4a'] },
  { sky: ['#1d2b53', '#7e5c9a'], sun: '#f4f1de', hills: ['#3b3f6b', '#2a2c50', '#181a35'], night: true },
  { sky: ['#ffcf70', '#ff7f50'], sun: '#fffbe6', hills: ['#d4693c', '#a64a2e', '#6e2f24'] },
  { sky: ['#b8e1dd', '#f0f7f4'], sun: '#ffffff', hills: ['#88b8a8', '#5f9384', '#3a6b60'] },
  { sky: ['#cdb4db', '#ffc8dd'], sun: '#fff0f5', hills: ['#a98bbf', '#7d6496', '#4f3f6b'] },
];

function svg(w: number, h: number, i: number): string {
  const s = SCENES[i % SCENES.length]!;
  const sunX = w * (0.25 + 0.5 * ((i * 37) % 100) / 100);
  const sunY = h * (s.night ? 0.22 : 0.3);
  const r = Math.min(w, h) * 0.09;
  const hill = (k: number): string => {
    const base = h * (0.55 + k * 0.13);
    const amp = h * (0.06 + 0.02 * k);
    const pts = Array.from({ length: 9 }, (_, j) => `${(w * j) / 8},${base - amp * Math.sin(j * 0.9 + i + k * 1.7)}`).join(' ');
    return `<polygon points="0,${h} ${pts} ${w},${h}" fill="${s.hills[k]}"/>`;
  };
  const stars = s.night ? Array.from({ length: 40 }, (_, j) => `<circle cx="${(j * 97 * (i + 3)) % w}" cy="${(j * 53) % (h * 0.5)}" r="${1 + (j % 3)}" fill="#fff" opacity="0.7"/>`).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.sky[0]}"/><stop offset="1" stop-color="${s.sky[1]}"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>${stars}
    <circle cx="${sunX}" cy="${sunY}" r="${r}" fill="${s.sun}" opacity="0.95"/>
    ${hill(0)}${hill(1)}${hill(2)}</svg>`;
}

const SIZES: Array<[number, number, 'jpeg' | 'png' | 'webp', string]> = [
  [3000, 2000, 'jpeg', ''], [2400, 1600, 'jpeg', ''], [1800, 2700, 'jpeg', 'portrait'], [1600, 2400, 'webp', 'portrait'],
  [4000, 2250, 'jpeg', ''], [2000, 3000, 'png', 'portrait'], [2560, 1440, 'webp', ''], [1500, 2250, 'jpeg', 'portrait'],
  [3200, 2400, 'png', ''], [2200, 3300, 'jpeg', 'portrait'], [2800, 1870, 'jpeg', 'trip'], [1700, 2550, 'jpeg', 'trip'],
];
let n = 0;
for (const [i, [w, h, fmt, sub]] of SIZES.entries()) {
  const out = sub ? join(dir, sub) : dir;
  mkdirSync(out, { recursive: true });
  const file = join(out, `test-${String(i + 1).padStart(2, '0')}.${fmt === 'jpeg' ? 'jpg' : fmt}`);
  await sharp(Buffer.from(svg(w, h, i))).toFormat(fmt, { quality: 82 }).toFile(file);
  n++;
}
console.log(`${n} test photos in ${dir}`);
