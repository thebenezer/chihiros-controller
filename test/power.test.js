import test from 'node:test';
import assert from 'node:assert/strict';
import { watts, withinPower, highest } from '../js/power.js';
import { TEMP_MIN, TEMP_MAX, temperatureLevels, scaleTo } from '../js/color.js';

// Read from My Chihiros on a real lamp.
const READINGS = [
  [[140, 0, 0, 0], 33], [[0, 140, 0, 0], 42], [[0, 0, 140, 0], 21], [[0, 0, 0, 140], 26],
  [[50, 50, 50, 50], 35], [[136, 88, 111, 45], 72], [[140, 140, 36, 0], 72],
];
const METER_AT_TOP = [[100, 100, 100, 100], [75, 133, 101, 91], [136, 88, 111, 49]]; // 74 W

test('estimate agrees with every reading', () => {
  for (const [mix, w] of READINGS) assert.ok(Math.abs(watts(mix) - w) < 1.3, `${mix}: ${watts(mix)} vs ${w}`);
  for (const mix of METER_AT_TOP) assert.ok(watts(mix) > 72.5, `${mix}: ${watts(mix)}`);
  assert.equal(watts([0, 0, 0, 0]), 0);
});

test('sliders stop where they do in My Chihiros', () => {
  assert.ok(Math.abs(highest(140, x => [136, 88, 111, x]) - 45) <= 4);
  assert.ok(Math.abs(highest(140, x => [140, 140, x, 0]) - 36) <= 6);
  for (let c = 0; c < 4; c++) assert.equal(highest(140, x => [0, 0, 0, 0].with(c, x)), 140);
});

test('temperature slider moves channels in small steps at every intensity', () => {
  const at = (k, i) => { const c = temperatureLevels(k); return scaleTo(c, highest(i, x => scaleTo(c, x))); };
  for (const i of [20, 100, 140]) for (let k = TEMP_MIN; k < TEMP_MAX; k += 10) {
    const a = at(k, i), b = at(k + 10, i);
    assert.ok(withinPower(a));
    assert.ok(a.every((x, c) => Math.abs(x - b[c]) <= 2), `${k} K at ${i}: ${a} -> ${b}`);
  }
});
