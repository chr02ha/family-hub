// Photo frame (indexing containment, rendering, opaque ids, metadata stripped, settings).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { PhotoFrame, indexFolder } from '../server/photos.ts';
import { validateSettingsPatch } from '../server/settings.ts';
import { silentLog, startStack } from './helpers.ts';

const img = (w: number, h: number, file: string, exif = false) => {
  let p = sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 160, b: 200 } } }).jpeg();
  if (exif) p = p.withExif({ IFD0: { Copyright: 'family-test' }, IFD3: { GPSLatitudeRef: 'N' } });
  return p.toFile(file);
};

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'fh-photos-'));
  const outside = mkdtempSync(join(tmpdir(), 'fh-outside-'));
  mkdirSync(join(root, 'vara'));
  await img(800, 600, join(root, 'land.jpg'), true);
  await img(600, 900, join(root, 'vara', 'p1.jpg'));
  await img(600, 900, join(root, 'vara', 'p2.JPEG'));
  await img(300, 200, join(root, '.hidden.jpg'));
  await img(300, 200, join(outside, 'secret.jpg'));
  writeFileSync(join(root, 'broken.jpg'), 'not an image');
  writeFileSync(join(root, 'notes.txt'), 'x');
  symlinkSync(join(outside, 'secret.jpg'), join(root, 'link.jpg'));
  symlinkSync(outside, join(root, 'linkdir'));
  return { root, outside, cleanup: () => { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); } };
}

test('index stays inside the folder: no hidden files, no symlinks out, images only', async () => {
  const f = await fixture();
  try {
    const files = (await indexFolder(f.root)).map((p) => p.slice(p.lastIndexOf('/') + 1)).sort();
    assert.deepEqual(files, ['broken.jpg', 'land.jpg', 'p1.jpg', 'p2.JPEG']);
    assert.deepEqual(await indexFolder(join(f.root, 'missing')), []);
  } finally {
    f.cleanup();
  }
});

test('frame serves rendered 1920x1200 slides by opaque id, strips metadata, skips broken files', async () => {
  const f = await fixture();
  const cache = mkdtempSync(join(tmpdir(), 'fh-cache-'));
  const frame = new PhotoFrame(f.root, cache, silentLog);
  await frame.start();
  const s = await startStack({ frame });
  try {
    const layouts = new Set<string>();
    // Order is shuffled: keep going (within the 20/min limit) until both layouts and the skip were seen.
    for (let i = 0; i < 18 && !(layouts.has('full') && layouts.has('pair') && frame.count === 3); i++) {
      const r = await (await fetch(`${s.base}/api/frame/next`)).json();
      if (!r.slide) continue;
      assert.match(r.slide.id, /^[a-f0-9]{24}$/);
      assert.ok(!JSON.stringify(r).includes('.jpg'), 'no file names to the browser');
      layouts.add(r.slide.layout);
      const res = await fetch(`${s.base}/api/frame/image/${r.slide.id}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      assert.deepEqual([meta.width, meta.height], [1920, 1200]);
      assert.equal(meta.exif, undefined, 'EXIF/GPS stripped');
    }
    assert.ok(layouts.has('full'));
    assert.ok(layouts.has('pair')); // the two portraits side by side
    assert.equal(frame.count, 3); // broken.jpg dropped after a failed render
    assert.equal((await fetch(`${s.base}/api/frame/image/${'0'.repeat(24)}`)).status, 404);
    assert.equal((await fetch(`${s.base}/api/frame/image/..%2F..%2Fetc%2Fpasswd`)).status, 404);
  } finally {
    await s.stop();
    await frame.stop();
    f.cleanup();
  }
});

test('no folder: the frame reports nothing to show; settings are validated', async () => {
  const s = await startStack();
  try {
    assert.deepEqual(await (await fetch(`${s.base}/api/frame/next`)).json(), { slide: null, count: 0 });
  } finally {
    await s.stop();
  }
  assert.equal(validateSettingsPatch({ frame_idle_minutes: 5, night_start: '22:30', night_dim: false }).ok, true);
  assert.equal(validateSettingsPatch({ palette: 'warm' }).ok, true); // extra palettes
  assert.equal(validateSettingsPatch({ palette: 'contrast' }).ok, true);
  assert.equal(validateSettingsPatch({ palette: 'neon' }).ok, false);
  for (const bad of [{ frame_idle_minutes: 0 }, { frame_idle_minutes: 2.5 }, { frame_interval_s: 5 }, { night_start: '24:00' }, { night_end: '7:00' }, { frame_enabled: 'yes' }]) {
    assert.equal(validateSettingsPatch(bad).ok, false, JSON.stringify(bad));
  }
});

test('albums: first-level folders, chosen ones only; "on this day" from the EXIF date; Admin-only list', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fh-albums-'));
  const cache = mkdtempSync(join(tmpdir(), 'fh-cache-'));
  mkdirSync(join(root, 'vara'));
  mkdirSync(join(root, 'iarna'));
  await img(600, 900, join(root, 'vara', 'p1.jpg'));
  await img(600, 900, join(root, 'vara', 'p2.jpg'));
  await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 20, g: 40, b: 60 } } }).jpeg()
    .withExif({ IFD2: { DateTimeOriginal: '2023:12:17 10:00:00' }, IFD3: { GPSLatitudeRef: 'N' } }).toFile(join(root, 'iarna', 'old.jpg'));
  await img(800, 600, join(root, 'root.jpg'));
  const frame = new PhotoFrame(root, cache, silentLog);
  frame.now = () => new Date('2026-12-17T09:00:00Z');
  let opts = { albums: null as string[] | null, onThisDay: true, timeZone: 'Europe/Bucharest' };
  await frame.start();
  const s = await startStack({ frame });
  frame.setOptions(() => opts); // after createApp (which wires the real settings)
  try {
    assert.deepEqual(frame.albums(), [{ name: 'iarna', count: 1 }, { name: 'vara', count: 2 }]);
    await new Promise((r) => setTimeout(r, 400)); // background EXIF dating
    // Taken on 17 Dec 2023: first, once per day, "3 years ago".
    const first = await frame.next();
    assert.equal(first?.years_ago, 3);
    for (let i = 0; i < 4; i++) assert.equal((await frame.next())?.years_ago, undefined);
    // Only the "vara" album: portraits only (never a full landscape slide).
    opts = { ...opts, albums: ['vara'] };
    await frame.next(); // the slide rendered ahead under the old choice
    for (let i = 0; i < 4; i++) assert.notEqual((await frame.next())?.layout, 'full');
    // HTTP: the list is admin only; the setting is validated.
    assert.deepEqual((await (await fetch(`${s.base}/api/admin/frame/albums`)).json()).albums.map((a: any) => a.name), ['iarna', 'vara']);
    s.config.trustIngress = false;
    assert.equal((await fetch(`${s.base}/api/admin/frame/albums`)).status, 401);
    for (const bad of [['../x'], ['.ascuns'], 'vara', ['a', 'a'], [''], [1]]) assert.equal(validateSettingsPatch({ frame_albums: bad }).ok, false, JSON.stringify(bad));
    assert.equal(validateSettingsPatch({ frame_albums: ['vara', 'Crăciun 2024'], frame_on_this_day: false }).ok, true);
  } finally {
    await s.stop();
    await frame.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test('an empty photos folder shows the built-in pictures, the family photos replace them', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fh-empty-'));
  const cache = mkdtempSync(join(tmpdir(), 'fh-cache-'));
  const frame = new PhotoFrame(root, cache, silentLog);
  try {
    await frame.start();
    assert.equal(frame.count, 5);
    assert.deepEqual(frame.albums(), []);
    const slide = await frame.next();
    assert.equal(slide?.layout, 'full');
    await sharp({ create: { width: 64, height: 40, channels: 3, background: '#336699' } }).jpeg().toFile(join(root, 'one.jpg'));
    await frame.reindex();
    assert.equal(frame.count, 1);
  } finally {
    await frame.stop();
    rmSync(root, { recursive: true, force: true });
    rmSync(cache, { recursive: true, force: true });
  }
});
