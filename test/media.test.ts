// Media players (playback, volume, source, radio presets), robot vacuums and cameras.
// Refusal cases first: unbound entities, unknown services / data, free-text sources, URLs from the browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkServiceCall } from '../server/ha/allowlist.ts';
import { validateSettingsPatch } from '../server/settings.ts';
import { startStack } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };
const j = (r: Response): Promise<any> => r.json();

test('allowlist: playback, volume, mute, source for media players; basic vacuum commands; nothing else', () => {
  const ok = (service: string, entity_id: string, data?: unknown) => checkServiceCall({ service, entity_id, data }).ok;
  for (const s of ['media_play_pause', 'media_play', 'media_pause', 'media_next_track', 'media_previous_track']) assert.ok(ok(`media_player.${s}`, 'media_player.x'), s);
  assert.ok(ok('media_player.volume_set', 'media_player.x', { volume_level: 0.4 }));
  assert.ok(!ok('media_player.volume_set', 'media_player.x', { volume_level: 1.5 }));
  assert.ok(!ok('media_player.volume_set', 'media_player.x', { volume_level: '0.4' }));
  assert.ok(ok('media_player.volume_mute', 'media_player.x', { is_volume_muted: true }));
  assert.ok(!ok('media_player.volume_mute', 'media_player.x', { is_volume_muted: 1 }));
  assert.ok(ok('media_player.select_source', 'media_player.x', { source: 'Spotify' }));
  assert.ok(!ok('media_player.select_source', 'media_player.x', { source: '' }));
  assert.ok(!ok('media_player.play_media', 'media_player.x', { media_content_id: 'http://evil', media_content_type: 'music' }), 'no URLs from the browser');
  assert.ok(!ok('media_player.media_play', 'media_player.x', { extra: 1 }));
  for (const s of ['start', 'pause', 'stop', 'return_to_base', 'locate']) assert.ok(ok(`vacuum.${s}`, 'vacuum.robot'), s);
  assert.ok(!ok('vacuum.start', 'vacuum.robot', { segments: [1] }));
  assert.ok(!ok('vacuum.send_command', 'vacuum.robot', { command: 'x' }));
  assert.ok(!ok('vacuum.start', 'light.x'));
  assert.ok(!ok('camera.turn_off', 'camera.gate'), 'cameras are display only');
});

test('radio presets setting: http(s) stream URLs only, no credentials, short names, max 12', () => {
  const p = (radio_presets: unknown) => validateSettingsPatch({ radio_presets }).ok;
  assert.ok(p([{ name: 'Magic FM', url: 'https://live.magicfm.ro/magicfm.aacp' }]));
  assert.ok(p([]));
  for (const bad of [
    [{ name: 'x', url: 'javascript:alert(1)' }], [{ name: 'x', url: 'file:///etc/passwd' }], [{ name: 'x', url: 'https://u:p@host/s' }],
    [{ name: '', url: 'https://a.b/s' }], [{ name: 'x'.repeat(41), url: 'https://a.b/s' }], [{ name: 'x', url: 'https://a.b/s', extra: 1 }],
    [{ name: 'x', url: 'not a url' }], 'x', Array.from({ length: 13 }, () => ({ name: 'x', url: 'https://a.b/s' })),
  ]) assert.equal(p(bad), false, JSON.stringify(bad).slice(0, 60));
});

test('media players, vacuums, cameras: minimal views, control only when bound, source from the device list, radio from presets', async () => {
  const s = await startStack();
  try {
    const post = (p: string, b: unknown) => fetch(`${s.base}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
    const control = (service: string, entity_id: string, data?: unknown) => post('/api/control', { service, entity_id, data });

    // Not in a widget yet: nothing works.
    assert.equal((await control('vacuum.start', 'vacuum.robot')).status, 403);
    assert.equal((await post('/api/media/radio', { entity_id: 'media_player.kitchen_speaker', preset: 0 })).status, 403);
    assert.equal((await fetch(`${s.base}/api/camera/camera.gate/snapshot`)).status, 403);
    assert.equal((await fetch(`${s.base}/api/media/media_player.kitchen_speaker/art`)).status, 403);

    for (const entity_id of ['media_player.kitchen_speaker', 'vacuum.robot', 'camera.gate']) assert.equal((await post('/api/admin/bindings', { entity_id })).status, 201, entity_id);
    const d = await j(await fetch(`${s.base}/api/dashboard`));
    const sp = d.entities['media_player.kitchen_speaker'];
    assert.equal(sp.volume, 35);
    assert.equal(sp.muted, false);
    assert.deepEqual(sp.sources, ['Spotify', 'Bluetooth', 'Radio']);
    assert.deepEqual(sp.can.sort(), ['group', 'mute', 'next', 'off', 'on', 'pause', 'play', 'play_media', 'prev', 'repeat', 'seek', 'shuffle', 'sound_mode', 'source', 'volume']);
    assert.match(sp.art, /^[a-z0-9]+$/);
    assert.ok(!JSON.stringify(d).includes('fake-proxy-token'), 'entity_picture tokens never reach the browser');
    const vac = d.entities['vacuum.robot'];
    assert.deepEqual([vac.state, vac.battery, vac.status], ['docked', 82, 'Încărcat']);
    assert.deepEqual(vac.can.sort(), ['fan_speed', 'locate', 'pause', 'return_to_base', 'start', 'stop']);
    assert.equal(d.entities['camera.gate'].stream, true);

    // Controls.
    s.config.trustIngress = false; // the wall may use them
    assert.equal((await control('vacuum.start', 'vacuum.robot')).status, 200);
    assert.equal(s.fake.states.get('vacuum.robot')!.state, 'cleaning');
    assert.equal((await control('media_player.volume_set', 'media_player.kitchen_speaker', { volume_level: 0.6 })).status, 200);
    assert.equal(s.fake.states.get('media_player.kitchen_speaker')!.attributes.volume_level, 0.6);
    assert.equal((await control('media_player.select_source', 'media_player.kitchen_speaker', { source: 'Netflix' })).status, 400, 'not in the device list');
    assert.equal((await control('media_player.select_source', 'media_player.kitchen_speaker', { source: 'Bluetooth' })).status, 200);

    // Radio: a preset index only; the URL comes from the settings.
    for (const bad of [{ entity_id: 'media_player.kitchen_speaker', preset: 9 }, { entity_id: 'media_player.kitchen_speaker', preset: '0' },
      { entity_id: 'media_player.kitchen_speaker', preset: 0, url: 'http://evil' }, { entity_id: 'vacuum.robot', preset: 0 }]) {
      assert.equal((await post('/api/media/radio', bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await post('/api/media/radio', { entity_id: 'media_player.kitchen_speaker', preset: 1 })).status, 200);
    // A Music Assistant player gets the radio through Music Assistant; the URL is still the preset's.
    const call = s.fake.calls.find((c) => c.service === 'play_media')!;
    assert.equal(call.domain, 'music_assistant');
    assert.deepEqual(call.data, { media_id: 'https://live.magicfm.ro/magicfm.aacp', media_type: 'radio' });

    // Pictures through the backend: images only, one HA request per camera per second, cover art by cache key.
    const before = s.fake.calls.filter((c) => c.service === 'camera_proxy').length;
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${s.base}/api/camera/camera.gate/snapshot`);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'image/png');
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      await r.arrayBuffer();
    }
    assert.equal(s.fake.calls.filter((c) => c.service === 'camera_proxy').length - before, 1, 'shared snapshot cache');
    assert.equal((await fetch(`${s.base}/api/camera/camera.garden/snapshot`)).status, 403, 'a camera not in a widget');
    assert.equal((await fetch(`${s.base}/api/camera/light.living/snapshot`)).status, 400);
    const art = await fetch(`${s.base}/api/media/media_player.kitchen_speaker/art`);
    assert.equal(art.status, 200);
    assert.equal(art.headers.get('content-type'), 'image/png');
    await art.arrayBuffer();

    // Live stream: multipart passed through; ends when the client leaves.
    const ctrl = new AbortController();
    const st = await fetch(`${s.base}/api/camera/camera.gate/stream`, { signal: ctrl.signal });
    assert.equal(st.status, 200);
    assert.match(st.headers.get('content-type') ?? '', /^multipart\/x-mixed-replace;boundary=frame$/);
    const reader = st.body!.getReader();
    const first = await reader.read();
    assert.ok(first.value && first.value.length > 0);
    ctrl.abort();
    await reader.cancel().catch(() => {});
  } finally {
    await s.stop();
  }
});

test('NVR: camera list = admin setting of offered cameras only; those cameras can be fetched, never controlled; 10 live streams max', async () => {
  // shape refusals first (pure)
  const p = (nvr_cameras: unknown) => validateSettingsPatch({ nvr_cameras }).ok;
  assert.ok(p([]));
  assert.ok(p(['camera.gate', 'camera.garden']));
  // first view when it opens: all (default) or a fixed size
  const l = (nvr_layout: unknown) => validateSettingsPatch({ nvr_layout }).ok;
  for (const ok of ['all', 1, 2, 4, 6, 8]) assert.ok(l(ok), String(ok));
  for (const bad of [0, 3, 5, 9, '4', 'max', null, 4.5]) assert.equal(l(bad), false, String(bad));
  for (const bad of ['camera.gate', null, ['camera.gate', 'camera.gate'], ['light.living'], ['camera.Gate'], ['camera.'], [1],
    Array.from({ length: 17 }, (_, i) => `camera.c${i}`)]) assert.equal(p(bad), false, JSON.stringify(bad).slice(0, 60));

  const s = await startStack();
  try {
    const put = (b: unknown) => fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(b) });
    const nvr = async () => ((await (await fetch(`${s.base}/api/nvr`)).json()) as { cameras: Array<Record<string, unknown>> }).cameras;
    assert.deepEqual(await nvr(), []);
    assert.equal((await fetch(`${s.base}/api/camera/camera.garden/snapshot`)).status, 403, 'not chosen yet');
    // only admins, only cameras the picker offers (exists, not hidden / disabled)
    s.config.trustIngress = false;
    assert.equal((await put({ nvr_cameras: ['camera.garden'] })).status, 401);
    s.config.trustIngress = true;
    assert.equal((await put({ nvr_cameras: ['camera.nope'] })).status, 400);
    assert.equal((await put({ nvr_cameras: ['camera.hidden_cam'] })).status, 400, 'hidden in HA: never offered');
    assert.equal((await put({ nvr_cameras: ['camera.gate', 'camera.garden'] })).status, 200);
    // public list in order: name + live flag only
    assert.deepEqual((await nvr()).map((c) => [c.entity_id, c.stream, c.available]), [['camera.gate', true, true], ['camera.garden', false, true]]);
    assert.deepEqual(Object.keys((await nvr())[0]!).sort(), ['available', 'entity_id', 'name', 'stream']);
    const snap = await fetch(`${s.base}/api/camera/camera.garden/snapshot`);
    assert.equal(snap.status, 200);
    await snap.arrayBuffer();
    // smaller pictures (HA camera_proxy width) from a fixed set only; cached apart from the full size
    for (const bad of ['0', '641', 'abc', '1280px', '']) assert.equal((await fetch(`${s.base}/api/camera/camera.garden/snapshot?w=${bad}`)).status, 400, bad);
    const small = await fetch(`${s.base}/api/camera/camera.garden/snapshot?w=640`);
    assert.equal(small.status, 200);
    await small.arrayBuffer();
    assert.ok(s.fake.calls.some((c) => c.service === 'camera_proxy' && c.entity_id === 'camera.garden' && (c.data as { width?: string }).width === '640'));
    // cached answers do not count against the HA limit: many screens on one picture are fine
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${s.base}/api/camera/camera.garden/snapshot?w=640`);
      assert.equal(r.status, 200);
      await r.arrayBuffer();
    }
    // never controllable
    const ctl = await fetch(`${s.base}/api/control`, { method: 'POST', headers: H, body: JSON.stringify({ service: 'camera.turn_off', entity_id: 'camera.garden' }) });
    assert.notEqual(ctl.status, 200);
    // 10 live streams at once, the 11th waits
    const ctrls: AbortController[] = [];
    const readers: Array<ReadableStreamDefaultReader<Uint8Array>> = [];
    try {
      for (let i = 0; i < 10; i++) {
        const c = new AbortController();
        ctrls.push(c);
        const r = await fetch(`${s.base}/api/camera/camera.gate/stream`, { signal: c.signal });
        assert.equal(r.status, 200, `stream ${i + 1}`);
        readers.push(r.body!.getReader());
        await readers.at(-1)!.read();
      }
      const extra = await fetch(`${s.base}/api/camera/camera.gate/stream`);
      assert.equal(extra.status, 429);
      await extra.arrayBuffer();
    } finally {
      for (const c of ctrls) c.abort();
      for (const r of readers) await r.cancel().catch(() => {});
    }
    // taken out of the list: refused again
    assert.equal((await put({ nvr_cameras: ['camera.gate'] })).status, 200);
    assert.equal((await fetch(`${s.base}/api/camera/camera.garden/snapshot`)).status, 403);
  } finally {
    await s.stop();
  }
});
