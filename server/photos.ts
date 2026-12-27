// Photo frame. THE ONLY MODULE THAT USES `sharp` (the backend's only runtime dependency): keep it
// isolated here so the rest of the backend stays dependency-free.
// SECURITY: only files inside the configured folder are read (realpath containment, symlinks that
// leave the folder are skipped, no hidden files). Browsers never see paths or file names: each slide
// gets a random id that maps to a rendered JPEG in the /tmp cache. sharp runs with concurrency 1 and
// an input-pixel limit, so a huge or hostile image cannot exhaust the Pi.
// COMPLIANCE: photos are personal data. File names are never logged or sent to browsers (they often
// contain people's names); rendered slides drop all metadata (EXIF/GPS) and live in /tmp only (not in
// /data, so they are not part of HA backups); the cache is wiped at start and capped.
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, realpath, rm, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import sharp from 'sharp';
import { defaultPhotos } from './default-photos.ts';
import type { Logger } from './logger.ts';
import { errorMessage } from './logger.ts';

sharp.concurrency(1);
sharp.cache({ memory: 64, files: 0, items: 20 });

export const SCREEN = { width: 1920, height: 1200 } as const;
const EXT = /\.(jpe?g|png|webp)$/i;
const MAX_FILES = 20_000;
const MAX_DEPTH = 8;
const MAX_INPUT_PIXELS = 80_000_000; // ~80 MP: every phone photo, not a decompression bomb
const CACHE_KEEP = 12;
const REINDEX_MS = 30 * 60_000;

interface Entry {
  path: string; // absolute, inside root
  portrait: boolean | null; // learnt lazily
  album: string; // first-level folder ('' = a photo directly in the root)
  taken?: string | null; // 'YYYY-MM-DD' from EXIF, learnt in the background (undefined = not read yet)
}

export interface Slide {
  id: string;
  layout: 'full' | 'pair' | 'backdrop';
  /** "On this day": taken this calendar day N years ago (EXIF date). */
  years_ago?: number;
}

export interface FrameOptions {
  albums: string[] | null;
  onThisDay: boolean;
  timeZone: string;
}

/**
 * The date a photo was taken, from its EXIF block only (DateTimeOriginal / DateTime are ASCII "YYYY:MM:DD hh:mm:ss";
 * the earliest plausible one wins). COMPLIANCE: nothing else is read from EXIF: no GPS, no camera owner.
 */
export function exifDate(exif: Buffer | undefined, maxYear: number): string | null {
  if (!exif) return null;
  let best: string | null = null;
  for (const m of exif.toString('latin1').matchAll(/(\d{4}):(\d{2}):(\d{2}) \d{2}:\d{2}:\d{2}/g)) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 1900 || y > maxYear || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    if (!best || iso < best) best = iso;
  }
  return best;
}
const todayIn = (tz: string, now: Date): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); // machine key, never shown
  } catch {
    return now.toISOString().slice(0, 10);
  }
};

/** Recursive, bounded, containment-checked listing. Returns absolute real paths. */
export async function indexFolder(root: string): Promise<string[]> {
  let base: string;
  try {
    base = await realpath(root);
  } catch {
    return [];
  }
  const out: string[] = [];
  const inside = (p: string): boolean => p === base || p.startsWith(base + sep);
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    names.sort();
    for (const name of names) {
      if (out.length >= MAX_FILES) return;
      if (name.startsWith('.')) continue;
      let real: string;
      try {
        real = await realpath(join(dir, name));
      } catch {
        continue;
      }
      if (!inside(real)) continue; // SECURITY: symlink pointing outside the folder
      let st;
      try {
        st = await stat(real);
      } catch {
        continue;
      }
      if (st.isDirectory()) await walk(real, depth + 1);
      else if (st.isFile() && EXT.test(name) && st.size > 0 && st.size < 60 * 1024 * 1024) out.push(real);
    }
  }
  await walk(base, 0);
  return [...new Set(out)];
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomBytes(4).readUInt32BE(0) % (i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const input = (p: string) => sharp(p, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();

async function isPortrait(e: Entry): Promise<boolean> {
  if (e.portrait !== null) return e.portrait;
  const m = await sharp(e.path, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  const swap = (m.orientation ?? 1) >= 5; // EXIF 5-8 = rotated 90°
  const w = (swap ? m.height : m.width) ?? 1;
  const h = (swap ? m.width : m.height) ?? 1;
  e.portrait = h > w;
  return e.portrait;
}

/** Landscape: cover. Two portraits: side by side. One portrait: over a blurred, darkened copy of itself. */
export async function renderSlide(paths: string[], out: string): Promise<void> {
  const { width: W, height: H } = SCREEN;
  if (paths.length === 2) {
    const half = Math.floor(W / 2);
    const [a, b] = await Promise.all(paths.map((p) => input(p).resize(half, H, { fit: 'cover' }).toBuffer()));
    await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } })
      .composite([{ input: a!, left: 0, top: 0 }, { input: b!, left: half, top: 0 }])
      .jpeg({ quality: 82, mozjpeg: true })
      .toFile(out);
    return;
  }
  const p = paths[0]!;
  const portrait = await isPortrait({ path: p, portrait: null });
  if (!portrait) {
    await input(p).resize(W, H, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
    return;
  }
  // Blur on a small copy then upscale: far cheaper on the Pi than blurring at full size.
  const back = await input(p).resize(192, 120, { fit: 'cover' }).blur(6).modulate({ brightness: 0.6 }).resize(W, H).toBuffer();
  const front = await input(p).resize(W, H, { fit: 'inside' }).toBuffer({ resolveWithObject: true });
  await sharp(back)
    .composite([{ input: front.data, left: Math.round((W - front.info.width) / 2), top: Math.round((H - front.info.height) / 2) }])
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(out);
}

/**
 * Keeps a shuffled queue of photos, renders the next slide ahead of time and serves rendered slides by
 * random id. Rendering is serialized (one at a time).
 */
export class PhotoFrame {
  #root: string;
  #cacheDir: string;
  #log: Logger;
  #all: Entry[] = [];
  #builtIn: string[] | null = null;
  #queue: Entry[] = [];
  #slides = new Map<string, { file: string; layout: Slide['layout'] }>();
  #order: string[] = [];
  #ahead: Promise<Slide | null> | null = null;
  #timer: ReturnType<typeof setInterval> | null = null;
  #indexing: Promise<void> | null = null;
  #chain: Promise<unknown> = Promise.resolve();
  #base = '';
  #options: () => FrameOptions = () => ({ albums: null, onThisDay: false, timeZone: 'UTC' });
  #poolKey = '';
  #shownToday = { day: '', paths: new Set<string>() };
  #dating = false;
  #stopped = false;
  now: () => Date = () => new Date();

  constructor(root: string, cacheDir: string, log: Logger) {
    this.#root = root;
    this.#cacheDir = cacheDir;
    this.#log = log;
  }

  async start(): Promise<void> {
    await rm(this.#cacheDir, { recursive: true, force: true });
    await mkdir(this.#cacheDir, { recursive: true, mode: 0o700 });
    await this.reindex();
    this.#timer = setInterval(() => void this.reindex(), REINDEX_MS);
    this.#timer.unref();
  }

  /** Settings source (albums, "on this day", family time zone); read on every slide, so changes apply at once. */
  setOptions(fn: () => FrameOptions): void {
    this.#options = fn;
  }

  /** First-level folders with their photo counts (Admin only). COMPLIANCE: folder names never reach the wall. */
  albums(): Array<{ name: string; count: number }> {
    const counts = new Map<string, number>();
    for (const e of this.#all) if (e.album) counts.set(e.album, (counts.get(e.album) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
  }

  #pool(): Entry[] {
    const want = this.#options().albums;
    if (!want) return this.#all;
    const set = new Set(want);
    const pool = this.#all.filter((e) => set.has(e.album));
    return pool.length ? pool : this.#all; // every chosen album gone: show everything rather than nothing
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#timer) clearInterval(this.#timer);
    await this.#ahead?.catch(() => null);
    await rm(this.#cacheDir, { recursive: true, force: true }).catch(() => {});
  }

  get count(): number {
    return this.#all.length;
  }

  reindex(): Promise<void> {
    this.#indexing ??= (async () => {
      try {
        let files = await indexFolder(this.#root);
        if (!files.length) {
          this.#builtIn ??= await defaultPhotos(join(this.#cacheDir, 'defaults'));
          files = this.#builtIn;
        }
        this.#base = await realpath(this.#root).catch(() => this.#root);
        const known = new Map(this.#all.map((e) => [e.path, e]));
        const albumOf = (p: string): string => {
          const parts = relative(this.#base, p).split(sep);
          return parts.length > 1 && parts[0] !== '..' ? parts[0]! : '';
        };
        this.#all = files.map((p) => known.get(p) ?? { path: p, portrait: null, album: albumOf(p) });
        this.#queue = this.#queue.filter((e) => files.includes(e.path));
        this.#log.info('photo frame indexed', { photos: files.length }); // COMPLIANCE: count only, no names
        void this.#dateAll();
      } catch (e) {
        this.#log.warn('photo frame index failed', { error: errorMessage(e) });
      } finally {
        this.#indexing = null;
      }
    })();
    return this.#indexing;
  }

  // Reads EXIF dates in the background, one file at a time with a pause (the Pi keeps serving the wall).
  async #dateAll(): Promise<void> {
    if (this.#dating) return;
    this.#dating = true;
    try {
      const maxYear = this.now().getUTCFullYear();
      for (const e of this.#all) {
        if (this.#stopped) return;
        if (e.taken !== undefined) continue;
        try {
          const m = await sharp(e.path, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
          e.taken = exifDate(m.exif, maxYear);
        } catch {
          e.taken = null;
        }
        await new Promise((r) => setTimeout(r, 15));
      }
    } finally {
      this.#dating = false;
    }
  }

  /** "On this day": an unseen photo taken today's month and day in an earlier year (once per photo per day). */
  #onThisDay(pool: Entry[]): { entry: Entry; years: number } | null {
    const o = this.#options();
    if (!o.onThisDay) return null;
    const today = todayIn(o.timeZone, this.now());
    if (this.#shownToday.day !== today) this.#shownToday = { day: today, paths: new Set() };
    const md = today.slice(5);
    const year = Number(today.slice(0, 4));
    const hits = pool.filter((e) => e.taken && e.taken.slice(5) === md && Number(e.taken.slice(0, 4)) < year && !this.#shownToday.paths.has(e.path));
    if (!hits.length) return null;
    const entry = hits[randomBytes(4).readUInt32BE(0) % hits.length]!;
    this.#shownToday.paths.add(entry.path);
    return { entry, years: year - Number(entry.taken!.slice(0, 4)) };
  }

  #take(): { entry: Entry; years?: number } | null {
    const pool = this.#pool();
    if (pool.length === 0) return null;
    const special = this.#onThisDay(pool);
    if (special) return special;
    const key = (this.#options().albums ?? []).join('\u0000');
    if (key !== this.#poolKey) {
      this.#poolKey = key;
      this.#queue = [];
    }
    if (this.#queue.length === 0) this.#queue = shuffle([...pool]);
    const entry = this.#queue.shift();
    return entry ? { entry } : null;
  }

  async #prepare(): Promise<Slide | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const took = this.#take();
      if (!took) return null;
      const first = took.entry;
      try {
        let paths = [first.path];
        let layout: Slide['layout'] = 'full';
        if (await isPortrait(first) && took.years === undefined) {
          const next = this.#queue[0];
          if (next && next !== first && (await isPortrait(next).catch(() => false))) {
            this.#queue.shift();
            paths = [first.path, next.path];
            layout = 'pair';
          } else layout = 'backdrop';
        }
        const id = randomBytes(12).toString('hex');
        const file = join(this.#cacheDir, `${id}.jpg`);
        if (relative(this.#cacheDir, file).includes('..')) throw new Error('bad_cache_path');
        await renderSlide(paths, file);
        if (took.years !== undefined && layout === 'full' && (await isPortrait(first))) layout = 'backdrop';
        this.#slides.set(id, { file, layout });
        this.#order.push(id);
        while (this.#order.length > CACHE_KEEP) {
          const old = this.#order.shift()!;
          const s = this.#slides.get(old);
          this.#slides.delete(old);
          if (s) await rm(s.file, { force: true });
        }
        return took.years !== undefined ? { id, layout, years_ago: took.years } : { id, layout };
      } catch (e) {
        // Unreadable / corrupt / too large: skip it (COMPLIANCE: no file name in the log).
        this.#log.warn('photo skipped', { error: errorMessage(e) });
        this.#all = this.#all.filter((x) => x !== first);
      }
    }
    return null;
  }

  /** The slide prepared ahead (or a fresh one), then starts preparing the following one. */
  next(): Promise<Slide | null> {
    // Serialized: two quick callers never get the same slide nor render in parallel.
    const run = this.#chain.then(async () => {
      const ready = this.#ahead ? await this.#ahead.catch(() => null) : null;
      const slide = ready ?? (await this.#prepare());
      this.#ahead = this.#prepare();
      this.#ahead.catch(() => null);
      return slide;
    });
    this.#chain = run.catch(() => null);
    return run;
  }

  /** Absolute path of a rendered slide, or null for unknown ids (never a path from the request). */
  file(id: string): string | null {
    if (!/^[a-f0-9]{24}$/.test(id)) return null;
    return this.#slides.get(id)?.file ?? null;
  }
}
