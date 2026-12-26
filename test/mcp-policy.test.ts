import test from 'node:test';
import assert from 'node:assert/strict';
import { hardDeniedName } from '../server/mcp/policy.ts';

test('MCP hard deny covers capitals, diacritics, Romanian inflections and camelCase', () => {
  for (const name of [
    'Front Door', 'Garage Door', 'GarageDoor', 'Door Lock', 'Ușă intrare', 'Ușile din spate', 'Poarta', 'Porții',
    'Garajul', 'Lacăt', 'Alarma casei', 'Pompei', 'Electrovalvă', 'switch.gate_privacy', 'switch.usa2',
  ]) assert.equal(hardDeniedName(name), true, name);
});

test('MCP hard deny leaves ordinary names alone', () => {
  for (const name of [
    'light.living', 'Lampă birou', 'Veioză portocalie', 'USB încărcător', 'switch.releu_1', 'Vanilie', 'Aspirator', 'Clock',
  ]) assert.equal(hardDeniedName(name), false, name);
});
