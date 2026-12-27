// Power estimate for a WRGB II Pro 60, fitted to readings from My Chihiros (see test/power.test.js).
// It is within about 1 W of those readings. Other lengths use a different wattage, but the
// limit on each mix of percentages should be similar.
export const MAX_LEVEL = 140;
// My Chihiros stops its sliders at 72 W. Its meter tops out at 74 W, which some of its own
// templates seem to exceed slightly, so 74 W readings only mean "74 or more".
export const MAX_WATTS = 72;

const BASE = 4.2;                            // drawn whenever the light is on
const AT_100 = [19.14, 24.97, 11.55, 14.78]; // extra watts for each channel at 100%
const CURVE = 1.174;                         // power rises a little faster than the slider

export const watts = levels => levels.some(Boolean)
  ? levels.reduce((sum, x, c) => sum + AT_100[c] * (x / 100) ** CURVE, BASE)
  : 0;

export const withinPower = levels =>
  levels.every(x => x <= MAX_LEVEL) && watts(levels) < MAX_WATTS + .5; // reads as 72 W

// Highest whole level up to `wanted` for which build(level) is a mix the lamp can run.
export function highest(wanted, build) {
  let level = wanted;
  while (level > 0 && !withinPower(build(level))) level--;
  return level;
}
