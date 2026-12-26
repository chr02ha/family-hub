import test from 'node:test';
import assert from 'node:assert/strict';
import { hardDeniedName } from '../server/mcp/policy.ts';

test('MCP hard deny covers capitals, diacritics, Romanian inflections and camelCase', () => {
  for (const name of [
    'Front Door', 'Garage Door', 'GarageDoor', 'Door Lock', 'Ușă intrare', 'Ușile din spate', 'Poarta', 'Porții',
    'Garajul', 'Lacăt', 'Alarma casei', 'Pompei', 'Electrovalvă', 'switch.gate_privacy', 'switch.usa2', 'switch.front_camera_privacy', 'Camera video curte', 'switch.doorbell_chime',
    'switch.nvr_recording', 'switch.camera_motion_detection', 'switch.frontdoor_strike', 'switch.smoke_detector',
    'switch.gas_heater', 'Robinet gaz', 'switch.water_main', 'switch.keypad_disarm',
  ]) assert.equal(hardDeniedName(name), true, name);
});

test('MCP hard deny leaves ordinary names alone', () => {
  for (const name of [
    'light.living', 'Lampă birou', 'Veioză portocalie', 'USB încărcător', 'switch.releu_1', 'Vanilie', 'Aspirator', 'Clock', 'Lumină cameră copii', 'Camera mare', 'Gazon',
  ]) assert.equal(hardDeniedName(name), false, name);
});
