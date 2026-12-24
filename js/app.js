import { CHANNELS, MAX_PERIODS, scheduleProblem } from './protocol.js';
import { Lamp } from './lamp.js';
import { BluetoothPort, SimulatedPort, isWrgb2Pro, pickLight } from './ports.js';

const $ = id => document.getElementById(id);
const HUES = ['#ff5a52', '#4fd16b', '#4d9bff', '#fff3d6'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const BUILT_IN = [
  { name: 'Viewing', levels: [60, 50, 55, 70] },
  { name: 'Plant growth', levels: [90, 75, 80, 90] },
  { name: 'Sunset', levels: [45, 12, 4, 8] },
  { name: 'Moonlight', levels: [0, 0, 6, 0] },
];
const newPeriod = () => ({ start: 600, end: 1080, ramp: 30, days: Array(7).fill(true), levels: [60, 50, 55, 70] });

const STORE = 'aquarium-light';
const state = { levels: [60, 50, 55, 70], on: false, presets: [], periods: [newPeriod()] };
try { Object.assign(state, JSON.parse(localStorage.getItem(STORE)), { on: false }); } catch { /* use defaults */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* private browsing */ } };

let lamp = null;
let device = null;    // the chosen Bluetooth light, kept for reconnecting
let label = '';
let mode = null;      // what we last told the lamp to do: 'manual', 'schedule' or null
let busy = false;

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function notify(text = '') { $('notice').textContent = text; $('notice').hidden = !text; }
function ask(title, text, yes) {
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-yes').textContent = yes;
  const dialog = $('ask');
  dialog.returnValue = 'no';
  dialog.showModal();
  return new Promise(done => dialog.addEventListener('close', () => done(dialog.returnValue === 'yes'), { once: true }));
}
const toTime = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromTime = text => { const [h, m] = text.split(':').map(Number); return text ? h * 60 + m : null; };

function mix([r, g, b, w]) {
  const rgb = [r + w * .9, g + w * .85, b + w * .75];
  const top = Math.max(...rgb, 1);
  return `rgb(${rgb.map(x => Math.round(x / top * 255)).join(' ')})`;
}
function slider(name, hue, value, onInput) {
  const id = `s${++slider.count}`;
  const input = el('input', { type: 'range', min: 0, max: 100, id });
  const out = el('output');
  const show = v => { input.value = v; input.style.setProperty('--fill', `${v}%`); out.textContent = `${v}%`; };
  input.style.setProperty('--hue', hue);
  input.addEventListener('input', () => { show(input.value); onInput(Number(input.value)); });
  show(value);
  return { show, node: el('div', { className: 'slider' }, el('label', { htmlFor: id, textContent: name }), input, out) };
}
slider.count = 0;

// ---------- manual light ----------
const sliders = CHANNELS.map((name, c) => slider(name, HUES[c], state.levels[c], v => {
  state.levels[c] = v;
  state.on = true;
  sendLevels();
}));
$('sliders').append(...sliders.map(s => s.node));

function useLevels(levels) {
  state.levels = [...levels];
  state.on = true;
  sliders.forEach((s, c) => s.show(levels[c]));
  sendLevels();
}
function sendLevels() {
  if (lamp?.connected) {
    mode = 'manual';
    lamp.setLevels(state.on ? state.levels : [0, 0, 0, 0]).catch(failed);
  }
  save();
  render();
}
$('power').onclick = () => {
  if (mode === 'schedule' || !state.on) {
    // From a schedule we don't know the current brightness, so the first tap always turns on.
    state.on = true;
    if (!state.levels.some(Boolean)) return useLevels(BUILT_IN[0].levels);
  } else state.on = false;
  sendLevels();
};

// ---------- presets ----------
function renderPresets() {
  $('presets').replaceChildren(...[...BUILT_IN, ...state.presets].map((p, i) => {
    const chip = el('div', { className: 'chip' }, el('button', { textContent: p.name, onclick: () => useLevels(p.levels) }));
    if (i >= BUILT_IN.length) {
      const remove = el('button', { className: 'remove', textContent: '×', onclick: async () => {
        if (!await ask(`Delete “${p.name}”?`, 'The light itself does not change.', 'Delete')) return;
        state.presets = state.presets.filter(x => x !== p);
        save(); renderPresets();
      } });
      remove.setAttribute('aria-label', `Delete ${p.name}`);
      chip.append(remove);
    }
    return chip;
  }));
}
$('save-preset').onsubmit = event => {
  event.preventDefault();
  const name = $('preset-name').value.trim();
  if (!name) return;
  if (BUILT_IN.some(p => p.name.toLowerCase() === name.toLowerCase())) return notify(`“${name}” is a built-in preset. Pick another name.`);
  const preset = { name, levels: [...state.levels] };
  const at = state.presets.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
  if (at < 0) state.presets.push(preset); else state.presets[at] = preset;
  notify(); $('preset-name').value = '';
  save(); renderPresets();
};

// ---------- schedule ----------
function drawDay(svg, p) {
  const end = p.end || 1440;
  const top = 60 - Math.max(...p.levels) * .54;
  const valid = p.start !== null && p.end !== null && end > p.start && p.ramp * 2 <= end - p.start;
  const points = valid ? `${p.start},60 ${p.start + p.ramp},${top} ${end - p.ramp},${top} ${end},60` : '';
  svg.innerHTML = '<path d="M360 0V60M720 0V60M1080 0V60" stroke="#2b626a" vector-effect="non-scaling-stroke"/><polygon/>';
  svg.lastChild.setAttribute('points', points);
  svg.lastChild.setAttribute('fill', mix(p.levels));
}
function periodCard(p, i) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 1440 60');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const changed = () => { drawDay(svg, p); save(); render(); };
  const time = (name, key) => {
    const input = el('input', { type: 'time', id: `${key}-${i}`, value: p[key] === null ? '' : toTime(p[key]) });
    input.oninput = () => { p[key] = fromTime(input.value); changed(); };
    return el('label', { textContent: name }, input);
  };
  const ramp = el('select', { id: `ramp-${i}` }, ...[0, 15, 30, 45, 60, 90, 120].map(m => el('option', { value: m, textContent: m ? `${m} minutes` : 'None' })));
  ramp.value = p.ramp;
  ramp.onchange = () => { p.ramp = Number(ramp.value); changed(); };
  const days = el('div', { className: 'days' }, ...DAYS.map((day, d) => {
    const button = el('button', { textContent: day.slice(0, 2) });
    button.setAttribute('aria-label', day);
    button.setAttribute('aria-pressed', p.days[d]);
    button.onclick = () => { p.days[d] = !p.days[d]; button.setAttribute('aria-pressed', p.days[d]); changed(); };
    return button;
  }));
  const levels = CHANNELS.map((name, c) => slider(name, HUES[c], p.levels[c], v => { p.levels[c] = v; changed(); }));
  const copy = el('button', { textContent: 'Copy levels from Light', onclick: () => {
    p.levels = [...state.levels];
    levels.forEach((s, c) => s.show(p.levels[c]));
    changed();
  } });
  const head = el('div', { className: 'row' }, el('h3', { textContent: `Period ${i + 1}` }));
  if (state.periods.length > 1) head.append(el('button', { textContent: 'Remove', onclick: () => { state.periods.splice(i, 1); save(); renderPeriods(); } }));
  drawDay(svg, p);
  return el('div', { className: 'period' }, head,
    el('div', { className: 'day' }, svg, el('div', { className: 'hours' }, ...['00', '06', '12', '18', '24'].map(h => el('span', { textContent: h })))),
    el('div', { className: 'fields' }, time('On at', 'start'), time('Off at', 'end'), el('label', { textContent: 'Sunrise and sunset' }, ramp)),
    days, el('div', {}, ...levels.map(s => s.node)), copy);
}
function renderPeriods() {
  $('periods').replaceChildren(...state.periods.map(periodCard));
  render();
}
$('add-period').onclick = () => {
  const taken = d => state.periods.some(p => p.days[d]);
  state.periods.push({ ...newPeriod(), days: DAYS.map((_, d) => !taken(d)) });
  save(); renderPeriods();
};
$('save-schedule').onclick = async () => {
  if (!await ask('Replace the lamp’s schedule?', 'This erases the sunrise/sunset schedule stored in the lamp, including one made in My Chihiros, and starts this one.', 'Replace')) return;
  await work('Saving…', async () => {
    try { await lamp.saveSchedule(state.periods); }
    catch (error) { throw new Error(`The schedule may be only partly saved. Reconnect and save again. (${error.message})`); }
    mode = 'schedule';
  });
};
$('run-schedule').onclick = () => work('Switching…', async () => { await lamp.runSchedule(); mode = 'schedule'; });

// ---------- connection ----------
function failed(error) { notify(error.message); render(); }

async function work(text, job) {
  busy = true; notify(); render(); $('status').textContent = text;
  try { await job(); } catch (error) {
    // NotFoundError is what the browser reports when the picker is closed.
    if (error.name !== 'NotFoundError') notify(error.message);
  } finally { busy = false; render(); }
}
async function open(port, name) {
  const next = new Lamp(port);
  next.onLost = () => { if (lamp !== next) return; mode = null; notify('Connection lost. Move closer to the lamp and reconnect.'); render(); };
  await next.connect();
  lamp?.disconnect();
  lamp = next; label = name; mode = null;
}
async function connectBluetooth(anyChihiros) {
  if (!navigator.bluetooth) return notify('This browser has no Bluetooth access. Use Chrome or Edge on Android or a computer, or the Bluefy app on iPhone. The page must be opened over https.');
  await work('Connecting…', async () => {
    let chosen = anyChihiros ? null : device;
    if (!chosen) {
      chosen = await pickLight(anyChihiros);
      if (!isWrgb2Pro(chosen.name) && !await ask('Is this a WRGB II Pro?', `“${chosen.name}” doesn't look like one. Other Chihiros devices, such as dosing pumps, could misread these commands.`, 'Connect anyway')) return;
    }
    await open(new BluetoothPort(chosen), chosen.name);
    device = chosen;
  });
}
$('connect').onclick = () => {
  if (!lamp?.connected) return connectBluetooth(false);
  lamp.disconnect(); lamp = null; mode = null; device = null; notify(); render();
};
$('other').onclick = () => connectBluetooth(true);
$('demo').onclick = () => work('Connecting…', () => open(new SimulatedPort(), 'Simulated lamp'));

// ---------- screen ----------
function render() {
  const online = Boolean(lamp?.connected);
  const problem = scheduleProblem(state.periods);
  const doing = { manual: 'manual control', schedule: 'running its schedule' }[mode];
  if (!busy) $('status').textContent = online ? [label, doing].filter(Boolean).join(', ') : 'Not connected';
  $('connect').textContent = online ? 'Disconnect' : device ? 'Reconnect' : 'Connect';
  $('connect').classList.toggle('primary', !online);
  for (const id of ['connect', 'other', 'demo']) $(id).disabled = busy;
  $('demo').hidden = $('other').hidden = online;

  const lit = state.on && mode !== 'schedule';
  $('power').textContent = lit ? 'Turn off' : 'Turn on';
  $('power').setAttribute('aria-pressed', lit);
  $('schedule-problem').textContent = problem ?? '';
  $('save-schedule').disabled = busy || !online || Boolean(problem);
  $('run-schedule').disabled = busy || !online;
  $('add-period').hidden = state.periods.length >= MAX_PERIODS || DAYS.every((_, d) => state.periods.some(p => p.days[d]));

  // Preview shows the sliders; the lamp doesn't report its current brightness.
  const dark = !state.on && mode === 'manual';
  const levels = dark ? [0, 0, 0, 0] : state.levels;
  const power = Math.min(1, levels.reduce((a, b) => a + b, 0) / 280) ** .6;
  document.documentElement.style.setProperty('--light', power ? mix(levels) : '#17343a');
  $('shade').style.opacity = .82 - power * .8;
  $('rays').style.opacity = power * .75;
  $('preview-note').textContent = dark ? 'Light off' : mode === 'manual' ? 'Colour preview' : 'Colour preview, not sent to a lamp';
}
renderPresets();
renderPeriods();
