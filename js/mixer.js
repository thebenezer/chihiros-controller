import { CHANNELS } from './protocol.js';
import { MAX_LEVEL, MAX_WATTS, highest, watts, withinPower } from './power.js';
import { TEMP_MIN, TEMP_MAX, temperatureLevels, intensityOf, scaleTo } from './color.js';

const HUES = ['#ff6b63', '#58d68d', '#5aa2ff', '#f4efe6'];
let count = 0;

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// A slider with − and + buttons. show(value, limit) also marks how far it can currently go.
function slider({ name, kind, min = 0, max = 100, step = 1, nudge = step, text, onInput }) {
  const id = `slider-${++count}`;
  const input = el('input', { type: 'range', min, max, step, id, className: kind });
  const out = el('output', { htmlFor: id });
  let current = min, limit = max;
  const at = value => `calc(${(value - min) / (max - min)} * (100% - var(--thumb)) + var(--thumb) / 2)`;

  const button = (sign, direction, word) => {
    const node = el('button', { type: 'button', className: 'nudge', textContent: sign });
    const stuck = () => direction < 0 ? current <= min : current >= limit;
    const press = () => { if (!stuck()) onInput(Math.min(limit, Math.max(min, current + direction * nudge))); };
    let timer, repeated = false;
    const stop = () => clearTimeout(timer);
    const repeat = () => { repeated = true; press(); if (!stuck()) timer = setTimeout(repeat, 90); };
    node.setAttribute('aria-label', `${word} ${name.toLowerCase()}`);
    node.onpointerdown = event => { if (event.button) return; stop(); repeated = false; timer = setTimeout(repeat, 400); };
    node.onpointerup = node.onpointerleave = node.onpointercancel = stop;
    node.oncontextmenu = event => event.preventDefault(); // a long press on a phone
    node.onclick = event => { if (!repeated || !event.detail) press(); repeated = false; };
    return { node, update: () => node.setAttribute('aria-disabled', stuck()) };
  };
  const less = button('−', -1, 'Decrease'), more = button('+', 1, 'Increase');

  const show = (value, upTo = max, words = text(value)) => {
    current = value;
    limit = upTo;
    input.value = value;
    input.style.setProperty('--at', at(value));
    input.style.setProperty('--free', limit >= max ? '100%' : at(limit));
    input.setAttribute('aria-valuetext', words);
    out.textContent = words;
    less.update();
    more.update();
  };
  input.addEventListener('input', () => onInput(Number(input.value))); // the mixer shows the result, which may be limited
  return { input, show, node: el('div', { className: 'slider' },
    el('label', { htmlFor: id, textContent: name }), out, el('div', { className: 'track' }, less.node, input, more.node)) };
}

// Temperature, intensity and per-channel sliders that edit target.levels and target.temp
// (temp is null once the channels were set some other way). Sliders stop at the power limit.
export function mixer(target, onChange) {
  const percent = v => `${v}%`;
  let colour = [...target.levels]; // unrounded, so repeated intensity changes don't shift the colour
  let wanted = intensityOf(target.levels); // what was asked for, which some colours can't reach

  const temp = slider({
    name: 'Temperature', kind: 'temp', min: TEMP_MIN, max: TEMP_MAX, step: 10, nudge: 50, text: v => `${v} K`,
    onInput(kelvin) {
      target.temp = kelvin;
      colour = temperatureLevels(kelvin);
      apply(wanted || 50);
    },
  });
  const intensity = slider({ name: 'Intensity', kind: 'intensity', max: MAX_LEVEL, text: percent, onInput: apply });
  const channels = CHANNELS.map((name, c) => {
    const s = slider({
      name, kind: 'channel', max: MAX_LEVEL, text: percent,
      onInput(value) {
        target.levels[c] = highest(value, x => target.levels.with(c, x));
        target.temp = null;
        refresh();
        onChange();
      },
    });
    s.input.style.setProperty('--hue', HUES[c]);
    return s;
  });

  const meter = el('div', { className: 'meter' }, el('span'));

  function apply(value) {
    wanted = value;
    target.levels = scaleTo(colour, highest(value, x => scaleTo(colour, x)));
    show();
    onChange();
  }
  function show() {
    temp.show(target.temp ?? (Number(temp.input.value) || 6500), TEMP_MAX, target.temp ? undefined : 'Custom');
    temp.input.classList.toggle('custom', !target.temp);
    intensity.show(intensityOf(target.levels), highest(MAX_LEVEL, x => scaleTo(colour, x)));
    channels.forEach((s, c) => s.show(target.levels[c], highest(MAX_LEVEL, x => target.levels.with(c, x))));
    const now = Math.round(watts(target.levels));
    meter.style.setProperty('--used', `${now / MAX_WATTS * 100}%`);
    meter.classList.toggle('full', now >= MAX_WATTS);
    meter.firstChild.textContent = now >= MAX_WATTS ? `About ${now} W, the limit` : `About ${now} W`;
  }
  // Call after changing the target from outside. All-zero levels keep the last colour, and
  // mixes over the power limit are dimmed to fit.
  function refresh() {
    if (target.levels.some(Boolean)) colour = [...target.levels];
    wanted = intensityOf(target.levels);
    if (!withinPower(target.levels)) target.levels = scaleTo(colour, highest(wanted, x => scaleTo(colour, x)));
    show();
  }
  temp.input.value = 6500;
  refresh();
  const node = el('div', { className: 'mixer' }, temp.node, intensity.node, meter,
    el('details', {}, el('summary', { textContent: 'Fine-tune channels' }), ...channels.map(s => s.node)));
  return { node, refresh };
}
