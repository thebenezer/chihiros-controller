// How far the channels can go before the lamp reaches full power.
//
// My Chihiros shows full power (74 W on a WRGB II Pro 60) for each of these mixes, and lets a
// channel go to 140% when the others are low enough. Three mixes can't fix four channel wattages,
// so what fits them is a range. These are its two extremes: each channel's share of full power at
// 100%. A mix is allowed only if it stays within full power at both, and so at anything between.
export const MAX_LEVEL = 140;
export const FULL_POWER_MIXES = [[100, 100, 100, 100], [75, 133, 101, 91], [136, 88, 111, 49]];
const SHARES = [
  [0, 0.02168, 0.80894, 0.16938],
  [0.41865, 0.37377, 0, 0.20757],
];

// Highest possible share of full power, where 1 is the limit.
export const powerUse = levels =>
  Math.max(...SHARES.map(share => share.reduce((sum, s, c) => sum + s * levels[c] / 100, 0)));

export const withinPower = levels =>
  levels.every(x => x <= MAX_LEVEL) && powerUse(levels) <= 1.0005; // allows for rounding above

// Highest whole level up to `wanted` for which build(level) is a mix the lamp can run.
export function highest(wanted, build) {
  let level = wanted;
  while (level > 0 && !withinPower(build(level))) level--;
  return level;
}
