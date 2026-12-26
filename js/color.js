export const TEMP_MIN = 2700;
export const TEMP_MAX = 10000;

// Approximate red, green, blue and white levels (brightest = 100) for a colour temperature.
// Uses a standard curve fit of black-body colour, adjusted so its two halves meet at 6600 K. The lamp's LEDs aren't calibrated, so this is
// a guide for the eye rather than a measured temperature.
export function temperatureLevels(kelvin) {
  const t = kelvin / 100;
  const rgb = [
    t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332,
    t <= 66 ? 99.47 * Math.log(t) - 161.12 : 291.94 * (t - 60) ** -0.0755,
    t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04,
  ].map(x => (Math.min(255, Math.max(0, x)) / 255) ** 2.2); // screen colour to light output
  const top = Math.max(...rgb);
  const levels = rgb.map(x => x / top * 100);
  return [...levels, Math.min(...levels)]; // white fills in what all three colours share
}

// Intensity is the level of the brightest channel; scaling to it keeps the colour the same.
export const intensityOf = levels => Math.max(...levels);
export function scaleTo(levels, intensity) {
  const top = intensityOf(levels);
  return levels.map(x => top ? Math.round(x / top * intensity) : intensity);
}

// Screen colour for a set of levels, always at full brightness.
export function mix([r, g, b, w]) {
  const rgb = [r + w * .9, g + w * .85, b + w * .75];
  const top = Math.max(...rgb);
  return top ? `rgb(${rgb.map(x => Math.round(x / top * 255)).join(' ')})` : 'rgb(255 255 255)';
}
