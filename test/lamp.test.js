import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/protocol.js';
import { Lamp } from '../js/lamp.js';
import { SimulatedPort } from '../js/ports.js';
import { withinPower } from '../js/power.js';

// Produced by the community Python library, so these are an independent check.
const v = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url)));
const hex = bytes => Buffer.from(bytes).toString('hex');
const everyDay = Array(7).fill(true);
const period = (extra = {}) => ({ start: 540, end: 1080, ramp: 30, days: everyDay, levels: [80, 70, 60, 90], ...extra });

test('messages match the reference library byte for byte', () => {
  assert.equal(hex(P.deviceInfo([0, 1])), v.info);
  assert.equal(hex(P.setClock([0, 2], new Date(2026, 11, 27, 21, 5, 9))), v.time); // a Sunday
  assert.equal(hex(P.manualMode([0, 3])), v.manual);
  assert.equal(hex(P.scheduleMode([0, 4])), v.scene);
  assert.equal(hex(P.clearSchedule([0, 5])), v.resetScenes);
  for (const [channel, level, want] of v.levels) assert.equal(hex(P.setLevel([0, 0x20], channel, level)), want);
  const days = [true, false, true, false, true, false, true];
  assert.equal(hex(P.addPeriod([1, 7], period({ start: 570, ramp: 45, days }))), v.period);
  assert.equal(hex(P.addPeriod([1, 8], period({ start: 720, end: 0, ramp: 0, levels: [1, 2, 3, 4] }))), v.periodMidnight);
  for (const [id, want] of v.ids) assert.deepEqual(P.nextId(id), want);
});

test('out-of-range levels are refused', () => {
  for (const bad of [-1, 141, 1.5, NaN]) assert.throws(() => P.setLevel([0, 1], 0, bad), RangeError);
  assert.throws(() => P.addPeriod([0, 1], period({ levels: [141, 0, 0, 0] })), RangeError);
});

test('schedule validation', () => {
  const none = Array(7).fill(false);
  assert.equal(P.scheduleProblem([period()]), null);
  assert.equal(P.scheduleProblem([period({ end: 0 })]), null);
  assert.match(P.scheduleProblem([]), /at least one/);
  assert.match(P.scheduleProblem([period({ end: 500 })]), /later/);
  assert.match(P.scheduleProblem([period({ end: 570 })]), /fit/);
  assert.match(P.scheduleProblem([period({ start: null })]), /both/);
  assert.match(P.scheduleProblem([period({ levels: [140, 140, 140, 140] })]), /power limit/);
  assert.match(P.scheduleProblem([period({ days: none })]), /one day/);
  assert.match(P.scheduleProblem([period(), period()]), /only be in one/);
});

async function connected() {
  const port = new SimulatedPort();
  const lamp = new Lamp(port, { gap: 0 });
  await lamp.connect();
  return { port, lamp };
}

test('connecting sets the clock but leaves the light and schedule alone', async () => {
  const { port } = await connected();
  assert.deepEqual(port.frames.map(f => [f[0], f[5]]), [[0x5a, 4], [0x5a, 9]]);
});

test('fast slider movement sends only the newest levels', async () => {
  const { port, lamp } = await connected();
  for (let i = 0; i <= 100; i++) lamp.setLevels([i, 10, 20, 30]);
  await lamp.setLevels([100, 10, 20, 30]);
  assert.deepEqual(port.levels, [100, 10, 20, 30]);
  assert.ok(port.frames.length < 15, `${port.frames.length} messages`);
});

test('saving replaces the schedule, and a slider then returns to manual', async () => {
  const { port, lamp } = await connected();
  await lamp.saveSchedule([period()]);
  await lamp.saveSchedule([period({ start: 600 })]);
  assert.equal(port.mode, 'schedule');
  assert.equal(port.periods.length, 1);
  assert.equal(port.periods[0][0], 10);
  await lamp.setLevels([1, 2, 3, 4]);
  assert.equal(port.mode, 'manual');
  assert.deepEqual(port.levels, [1, 2, 3, 4]);
});

test('an invalid schedule never touches the lamp', async () => {
  const { port, lamp } = await connected();
  const before = port.frames.length;
  await assert.rejects(lamp.saveSchedule([]));
  assert.equal(port.frames.length, before);
});

test('a dropped connection rejects commands, and reconnecting recovers', async () => {
  const { port, lamp } = await connected();
  let lost = 0;
  lamp.onLost = () => lost++;
  await lamp.setLevels([5, 5, 5, 5]);
  port.drop();
  assert.equal(lost, 1);
  await assert.rejects(lamp.setLevels([9, 9, 9, 9]), /not connected/);
  await lamp.connect();
  await lamp.setLevels([9, 9, 9, 9]);
  assert.deepEqual(port.levels, [9, 9, 9, 9]);
});

test('no step between two bright mixes goes over the limit', async () => {
  const bright = [[96, 96, 96, 96], [75, 116, 101, 91], [136, 88, 111, 45]];
  const { port, lamp } = await connected();
  for (const mix of [...bright, [140, 0, 0, 0], ...bright.toReversed()]) {
    await lamp.setLevels(mix);
    assert.deepEqual(port.levels, mix);
  }
  const now = [0, 0, 0, 0];
  for (const f of port.frames.filter(f => f[0] === 0x5a && f[5] === 7)) {
    now[f[6]] = f[7];
    assert.ok(withinPower(now), `${now}`);
  }
  await assert.rejects(lamp.setLevels([140, 140, 140, 140]), /power limit/);
});
