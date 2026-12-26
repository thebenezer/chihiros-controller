import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMP_MIN, TEMP_MAX, temperatureLevels, scaleTo } from '../js/color.js';

test('every temperature and intensity gives levels the lamp accepts', () => {
  for (let k = TEMP_MIN; k <= TEMP_MAX; k += 100) for (const i of [0, 1, 50, 100]) {
    const levels = scaleTo(temperatureLevels(k), i);
    assert.equal(levels.length, 4);
    assert.ok(levels.every(x => Number.isInteger(x) && x >= 0 && x <= 100), `${k} K at ${i}%: ${levels}`);
    assert.equal(Math.max(...levels), i);
  }
});

test('warm is red-heavy, cool is blue-heavy, and the change is smooth', () => {
  const ratio = k => { const [r, , b] = temperatureLevels(k); return b / r; };
  assert.ok(ratio(TEMP_MIN) < .2);
  assert.ok(ratio(TEMP_MAX) > 1.3);
  for (let k = TEMP_MIN; k < TEMP_MAX; k += 100) {
    assert.ok(ratio(k + 100) >= ratio(k) - .01, `${k} K`);
    const a = temperatureLevels(k), b = temperatureLevels(k + 100);
    assert.ok(a.every((x, i) => Math.abs(x - b[i]) < 6), `jump at ${k} K`);
  }
});
