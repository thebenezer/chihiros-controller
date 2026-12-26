import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_POWER_MIXES, powerUse, withinPower, highest } from '../js/power.js';
import { TEMP_MIN, TEMP_MAX, temperatureLevels, scaleTo } from '../js/color.js';

test('the mixes from My Chihiros are exactly at the limit', () => {
  for (const mix of FULL_POWER_MIXES) {
    assert.ok(Math.abs(powerUse(mix) - 1) < .001, `${mix}: ${powerUse(mix)}`);
    assert.ok(withinPower(mix));
    assert.ok(!withinPower(mix.map(x => x + 1)));
  }
});

test('with all channels at 100 none can rise until another is lowered', () => {
  const all = [100, 100, 100, 100];
  for (let c = 0; c < 4; c++) assert.equal(highest(140, x => all.with(c, x)), 100);
  assert.equal(highest(140, x => [0, x, 0, 0]), 140);
});

test('temperature slider moves channels in small steps at every intensity', () => {
  const at = (k, i) => { const c = temperatureLevels(k); return scaleTo(c, highest(i, x => scaleTo(c, x))); };
  for (const i of [20, 100, 140]) for (let k = TEMP_MIN; k < TEMP_MAX; k += 10) {
    const a = at(k, i), b = at(k + 10, i);
    assert.ok(withinPower(a));
    assert.ok(a.every((x, c) => Math.abs(x - b[c]) <= 2), `${k} K at ${i}: ${a} -> ${b}`);
  }
});
