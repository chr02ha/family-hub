// Robustness checks: font MIME types, weather request dedupe,
// in-memory settings for the state_changed hot path.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { startStack, waitFor } from './helpers.ts';

const H = { 'content-type': 'application/json', 'x-fh': '1' };

test('static: fonts get proper content types', async () => {
  const s = await startStack();
  try {
    writeFileSync(join(s.config.staticDir, 'a.woff'), 'x');
    writeFileSync(join(s.config.staticDir, 'a.woff2'), 'x');
    assert.equal((await fetch(`${s.base}/a.woff`)).headers.get('content-type'), 'font/woff');
    assert.equal((await fetch(`${s.base}/a.woff2`)).headers.get('content-type'), 'font/woff2');
  } finally {
    await s.stop();
  }
});

test('weather: parallel requests on a cold cache call get_forecasts once', async () => {
  const s = await startStack();
  try {
    await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ weather_entity: 'weather.openweathermap' }) });
    const before = s.fake.calls.filter((c) => c.service === 'get_forecasts').length;
    const all = await Promise.all(Array.from({ length: 8 }, () => fetch(`${s.base}/api/weather`).then((r) => r.json() as Promise<any>)));
    assert.ok(all.every((w) => w.forecastType === 'hourly' && w.forecast.length === 24));
    assert.equal(s.fake.calls.filter((c) => c.service === 'get_forecasts').length - before, 1);
  } finally {
    await s.stop();
  }
});

test('sse: weather entity change still pushes weather after the setting changes', async () => {
  const s = await startStack();
  const ctrl = new AbortController();
  try {
    await fetch(`${s.base}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ weather_entity: 'weather.forecast_home' }) });
    const res = await fetch(`${s.base}/api/events`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    let text = '';
    const pump = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        text += new TextDecoder().decode(value);
      }
    })().catch(() => {});
    await waitFor(() => text.includes('event: hello'));
    s.fake.setState('weather.openweathermap', 'rainy');   // not the chosen entity: no push
    s.fake.setState('weather.forecast_home', 'snowy');    // chosen entity: push
    await waitFor(() => text.includes('snowy'));
    assert.ok(!text.includes('rainy'));
    ctrl.abort();
    await pump;
  } finally {
    ctrl.abort();
    await s.stop();
  }
});
