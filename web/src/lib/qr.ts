// Minimal QR code encoder (byte mode, error correction M, versions 1-6): enough for the pairing
// link, without a dependency. Versions above 6 would need version-information blocks.

// Per version: data codewords per block, error-correction codewords per block, number of blocks.
const VERSIONS: ReadonlyArray<readonly [number, number, number]> = [
  [16, 10, 1], [28, 16, 1], [44, 26, 1], [32, 18, 2], [43, 24, 2], [27, 16, 4],
];

const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 256) x ^= 0x11d;
}
const mul = (a: number, b: number): number => (a && b ? EXP[(LOG[a]! + LOG[b]!) % 255]! : 0);

/** Reed-Solomon remainder of `data` for `n` error-correction codewords. */
function ecc(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j]! ^= c;
      next[j + 1]! ^= mul(c, EXP[i]!);
    });
    gen = next;
  }
  const rem = new Array<number>(n).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift()!;
    rem.push(0);
    for (let j = 0; j < n; j++) rem[j]! ^= mul(gen[j + 1]!, factor);
  }
  return rem;
}

const MASKS: ReadonlyArray<(r: number, c: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function codewords(bytes: Uint8Array, version: number): number[] {
  const [perBlock, ecLen, blocks] = VERSIONS[version - 1]!;
  const bits: number[] = [];
  const put = (value: number, n: number): void => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4); // byte mode
  put(bytes.length, 8);
  for (const b of bytes) put(b, 8);
  const capacity = perBlock * blocks * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * perBlock, (i + 1) * perBlock));
  const checks = parts.map((p) => ecc(p, ecLen));
  const out: number[] = [];
  for (let i = 0; i < perBlock; i++) for (const p of parts) out.push(p[i]!);
  for (let i = 0; i < ecLen; i++) for (const c of checks) out.push(c[i]!);
  return out;
}

/** How hard a symbol is to scan (the standard's four penalty rules). */
function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  let dark = 0;
  for (let axis = 0; axis < 2; axis++) {
    for (let i = 0; i < n; i++) {
      let line = '';
      for (let j = 0; j < n; j++) line += (axis ? m[j]![i] : m[i]![j]) ? '1' : '0';
      for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
      score += 40 * (line.match(/(?=00001011101|10111010000)/g)?.length ?? 0);
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r]![c]) dark++;
      if (r < n - 1 && c < n - 1 && m[r]![c] === m[r]![c + 1] && m[r]![c] === m[r + 1]![c] && m[r]![c] === m[r + 1]![c + 1]) score += 3;
    }
  }
  return score + 10 * Math.floor(Math.abs((dark * 20) / (n * n) - 10));
}

/** The symbol as rows of modules (true = dark), without the quiet zone; null when the text is too long. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(text);
  const version = VERSIONS.findIndex(([per, , blocks]) => bytes.length <= per * blocks - 2) + 1;
  if (!version) return null;
  const size = 17 + 4 * version;
  const base = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    base[r]![c] = dark;
    fixed[r]![c] = true;
  };
  // Timing lines first: the finder patterns draw over their ends.
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]] as const) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(r0 + r, c0 + c, ring !== 2 && ring !== 4);
      }
    }
  }
  if (version > 1) {
    const at = size - 7;
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(at + r, at + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  // Format information: two copies of 15 bits around the finders, plus the fixed dark module.
  const format = (mask: number, put: (r: number, c: number, dark: boolean) => void): void => {
    const data = mask; // error correction level M is 00
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i: number): boolean => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) put(i, 8, bit(i));
    put(7, 8, bit(6));
    put(8, 8, bit(7));
    put(8, 7, bit(8));
    for (let i = 9; i < 15; i++) put(8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) put(8, size - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) put(size - 15 + i, 8, bit(i));
    put(size - 8, 8, true);
  };
  format(0, set); // reserves the places

  // Data zigzags upwards and downwards in two-module columns, right to left.
  const stream = codewords(bytes, version);
  const places: Array<[number, number]> = [];
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const up = ((right + 1) & 2) === 0;
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) if (!fixed[r]![c]) places.push([r, c]);
    }
  }

  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  MASKS.forEach((mask, k) => {
    const m = base.map((row) => row.slice());
    places.forEach(([r, c], i) => {
      const dark = ((stream[i >>> 3] ?? 0) >>> (7 - (i & 7))) & 1;
      m[r]![c] = (dark === 1) !== mask(r, c);
    });
    format(k, (r, c, dark) => (m[r]![c] = dark));
    const score = penalty(m);
    if (score < bestScore) {
      best = m;
      bestScore = score;
    }
  });
  return best;
}
