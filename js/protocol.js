// Message encoding for Chihiros WRGB II Pro lights.
// Unofficial protocol, documented by https://github.com/TheMicDiet/chihiros-led-control (MIT).

import { MAX_LEVEL, withinPower } from './power.js';

export const CHANNELS = ['Red', 'Green', 'Blue', 'White']; // index = channel id on the wire
export const MAX_PERIODS = 7;
const RESERVED = 0x5a; // never allowed in a message id

export function nextId([hi, lo]) {
  do {
    if (hi === 255 && lo === 255) [hi, lo] = [0, 1];
    else if (lo === 255) [hi, lo] = [hi + 1, 0];
    else lo++;
  } while (hi === RESERVED || lo === RESERVED);
  return [hi, lo];
}

export function frame(command, mode, id, params) {
  const bytes = [command, 1, params.length + 5, ...id, mode, ...params];
  const checksum = bytes.slice(1).reduce((a, b) => a ^ b, 0);
  return Uint8Array.from([...bytes, checksum]);
}

export const deviceInfo = id => frame(0x5a, 4, id, [1]);
export const manualMode = id => frame(0x5a, 5, id, [11, 255, 255]);
export const scheduleMode = id => frame(0x5a, 5, id, [18, 255, 255]);
export const clearSchedule = id => frame(0x5a, 5, id, [40, 255, 255]);

export const setClock = (id, t) => frame(0x5a, 9, id, [
  t.getFullYear() - 2000, t.getMonth() + 1, t.getDay() || 7, // Monday = 1 ... Sunday = 7
  t.getHours(), t.getMinutes(), t.getSeconds(),
]);

export function setLevel(id, channel, level) {
  checkLevel(level);
  return frame(0x5a, 7, id, [channel, level]);
}

// period: {start, end, ramp, days, levels}; start/end/ramp in minutes, days = 7 booleans from Monday
export function addPeriod(id, p) {
  p.levels.forEach(checkLevel);
  const end = p.end % 1440 === 0 ? 1439 : p.end;
  return frame(0xa5, 25, id, [
    Math.floor(p.start / 60), p.start % 60, Math.floor(end / 60), end % 60,
    p.ramp, dayMask(p.days), ...p.levels, 255, 255, 255, 255,
  ]);
}

export const dayMask = days => days.reduce((mask, on, i) => mask | (on ? 64 >> i : 0), 0);

function checkLevel(level) {
  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) throw new RangeError(`Bad level: ${level}`);
}

// Returns a message for the user, or null when the schedule can be sent.
export function scheduleProblem(periods) {
  if (!periods.length) return 'Add at least one period.';
  if (periods.length > MAX_PERIODS) return `The lamp holds up to ${MAX_PERIODS} periods.`;
  const used = Array(7).fill(false);
  for (const [i, p] of periods.entries()) {
    const name = `Period ${i + 1}: `;
    if (!Number.isInteger(p.start) || !Number.isInteger(p.end)) return `${name}set both an on and an off time.`;
    const end = p.end || 1440; // midnight means the end of the day
    if (end <= p.start) return `${name}the off time must be later than the on time, on the same day.`;
    if (p.ramp * 2 > end - p.start) return `${name}sunrise and sunset don't fit between those times.`;
    if (!withinPower(p.levels)) return `${name}those levels are above the lamp's power limit.`;
    if (!p.days.some(Boolean)) return `${name}pick at least one day.`;
    if (p.days.some((on, d) => on && used[d])) return `${name}each day can only be in one period.`;
    p.days.forEach((on, d) => { used[d] ||= on; });
  }
  return null;
}
