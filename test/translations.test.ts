import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const dir = new URL('../translations/', import.meta.url);
const read = (file: string): Record<string, string> => JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const en = read('en.json');
const base = (key: string): string => key.replace(/\.(zero|one|two|few|many|other)$/, '.other');
const placeholders = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

for (const file of files) {
  test(`translation ${file}: a language code, its name, known keys and placeholders`, (t) => {
    assert.match(file, /^[a-z]{2,3}(-[A-Z]{2})?\.json$/);
    const dict = read(file);
    assert.ok(dict._language, '_language');
    assert.doesNotThrow(() => new Intl.DateTimeFormat(dict._locale), '_locale');
    for (const [key, text] of Object.entries(dict)) {
      const ref = en[key] ?? en[base(key)];
      assert.ok(ref !== undefined, `unknown key ${key}`);
      if (key.startsWith('_')) continue;
      const extra = placeholders(text).filter((p) => !placeholders(ref).includes(p) && p !== '{n}');
      assert.deepEqual(extra, [], `unknown placeholders in ${key}`);
    }
    const missing = Object.keys(en).filter((k) => !(k in dict));
    if (missing.length) t.diagnostic(`${missing.length} texts not translated yet`);
  });
}

test('translations: Romanian stays complete', () => {
  const ro = read('ro.json');
  assert.deepEqual(Object.keys(en).filter((k) => !(k in ro)), []);
});
