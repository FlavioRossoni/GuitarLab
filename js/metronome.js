// Metronomo con accenti, suddivisioni, allenamento velocità e battute mute
import { settings } from './settings.js';
import { transport, click, bus, ensureAudio } from './audio.js';
import { el, bpmControl, keepAwake, options, clamp } from './util.js';

const ICON = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M9 3h6l4 18H5zM12 17l5-11"/><path stroke="currentColor" stroke-width="2" d="M7 15h10"/></svg>';

const METERS = [
  ['2/4', 2], ['3/4', 3], ['4/4', 4], ['5/4', 5], ['6/8', 6], ['7/8', 7], ['12/8', 12],
];

let ui = {};
let beats = [2, 1, 1, 1]; // 2 = accento, 1 = normale, 0 = muto
let subdiv = 1;
let meterLabel = '4/4';
let bpm;
let trainer = { on: false, step: 5, every: 4, target: 160 };
let gap = { on: false, play: 2, mute: 2 };

function mount(root) {
  bpm = settings.get('bpm');
  ui.bpm = bpmControl({
    value: bpm,
    onChange: (v) => { bpm = v; settings.set('bpm', v); if (isMine()) transport.bpm = v; },
  });
  ui.beats = el('div', { class: 'beats' });
  ui.flash = el('div', { class: 'flash' });
  ui.play = el('button', { class: 'btn big primary', onclick: toggle }, '▶ Avvia');

  ui.meters = el('div', { class: 'chips' }, METERS.map(([label, n]) =>
    el('button', { class: 'chip' + (n === 4 ? ' on' : ''), onclick: (e) => setMeter(n, e.currentTarget) }, label)));

  ui.sub = el('select', { 'aria-label': 'Suddivisione' });
  options(ui.sub, [[1, 'Solo battiti'], [2, 'Ottavi'], [3, 'Terzine'], [4, 'Sedicesimi']], subdiv);
  ui.sub.addEventListener('change', () => { subdiv = Number(ui.sub.value); restartIfMine(); });

  ui.sound = el('select', { 'aria-label': 'Suono' });
  options(ui.sound, [['beep', 'Beep'], ['wood', 'Legnetto'], ['hat', 'Hi-hat']], settings.get('clickSound'));
  ui.sound.addEventListener('change', () => settings.set('clickSound', ui.sound.value));

  ui.vol = el('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: 1 });
  ui.vol.addEventListener('input', () => { if (bus.click) bus.click.gain.value = Number(ui.vol.value); });

  // allenamento velocità
  const num = (val, min, max, onchange) => {
    const i = el('input', { type: 'number', min, max, value: val, inputmode: 'numeric' });
    i.addEventListener('change', () => { i.value = clamp(Number(i.value) || val, min, max); onchange(Number(i.value)); });
    return i;
  };
  const trOn = el('input', { type: 'checkbox' });
  trOn.addEventListener('change', () => { trainer.on = trOn.checked; });
  const gapOn = el('input', { type: 'checkbox' });
  gapOn.addEventListener('change', () => { gap.on = gapOn.checked; });

  root.append(
    el('div', { class: 'card' }, ui.bpm.root),
    el('div', { class: 'card' }, ui.flash, ui.beats,
      el('p', { class: 'hint', style: 'text-align:center' }, 'Tocca un cerchio per cambiare: accento → normale → muto')),
    ui.play,
    el('div', { class: 'card' }, el('h3', {}, 'Tempo e suono'), ui.meters,
      el('div', { class: 'grid2', style: 'margin-top:12px' },
        el('label', {}, 'Suddivisione', ui.sub),
        el('label', {}, 'Suono', ui.sound)),
      el('label', { style: 'margin-top:10px' }, 'Volume click', ui.vol)),
    el('div', { class: 'card' }, el('h3', {}, 'Allenamento'),
      el('label', { class: 'inline' }, trOn, 'Aumenta la velocità gradualmente'),
      el('div', { class: 'grid2', style: 'margin:8px 0 14px' },
        el('label', {}, '+ BPM', num(trainer.step, 1, 30, (v) => trainer.step = v)),
        el('label', {}, 'ogni N battute', num(trainer.every, 1, 32, (v) => trainer.every = v)),
        el('label', {}, 'fino a BPM', num(trainer.target, 40, 300, (v) => trainer.target = v))),
      el('label', { class: 'inline' }, gapOn, 'Battute mute (allena il tempo interno)'),
      el('div', { class: 'grid2', style: 'margin-top:8px' },
        el('label', {}, 'Battute con click', num(gap.play, 1, 16, (v) => gap.play = v)),
        el('label', {}, 'Battute mute', num(gap.mute, 1, 16, (v) => gap.mute = v)))),
  );
  renderBeats();
}

function setMeter(n, chip) {
  meterLabel = chip.textContent;
  ui.meters.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === chip));
  beats = Array.from({ length: n }, (_, i) => (i === 0 ? 2 : 1));
  if (n === 6) beats[3] = 2;                 // 6/8: accenti su 1 e 4
  if (n === 12) [3, 6, 9].forEach((i) => beats[i] = 2);
  if (n === 7) { beats[2] = 2; beats[4] = 2; } // 7/8: 2+2+3
  if (n === 5) beats[3] = 2;                 // 5/4: 3+2
  renderBeats();
  restartIfMine();
}

function renderBeats() {
  ui.beats.replaceChildren(...beats.map((lvl, i) => el('button', {
    class: 'beat', 'data-level': lvl, 'aria-label': 'Battito ' + (i + 1),
    onclick: () => { beats[i] = lvl === 2 ? 1 : lvl === 1 ? 0 : 2; renderBeats(); },
  }, String(i + 1))));
}

const isMine = () => transport.owner === 'metronome';

function restartIfMine() { if (isMine()) { transport.stop(); start(); } }

async function start() {
  await ensureAudio();
  if (bus.click) bus.click.gain.value = Number(ui.vol.value);
  transport.bpm = bpm;
  const startBpm = bpm;
  await transport.start('metronome', {
    spb: subdiv,
    label: () => `Metronomo ${meterLabel}` + (trainer.on ? ' (allenamento velocità)' : ''),
    onStep: (step, t) => {
      const sub = step % subdiv;
      const beatAbs = Math.floor(step / subdiv);
      const beat = beatAbs % beats.length;
      const bar = Math.floor(beatAbs / beats.length);

      // allenamento velocità: a inizio misura
      if (trainer.on && sub === 0 && beat === 0 && bar > 0 && bar % trainer.every === 0) {
        const nb = Math.min(trainer.target, startBpm + trainer.step * (bar / trainer.every));
        if (nb !== transport.bpm) {
          transport.bpm = nb;
          transport.visual(t, () => { bpm = nb; ui.bpm.set(nb); });
        }
      }
      const muted = gap.on && (bar % (gap.play + gap.mute)) >= gap.play;
      const lvl = beats[beat];
      if (!muted && lvl > 0) {
        if (sub === 0) click(t, lvl === 2 ? 2 : 1);
        else click(t, 0);
      }
      if (sub === 0) {
        transport.visual(t, () => light(beat, lvl === 2 && !muted, muted));
      }
    },
    onStop: () => {
      ui.play.textContent = '▶ Avvia';
      ui.play.classList.add('primary');
      light(-1);
      keepAwake(false);
    },
  });
  ui.play.textContent = '■ Ferma';
  ui.play.classList.remove('primary');
  keepAwake(true);
}

function light(i, strong = false, muted = false) {
  [...ui.beats.children].forEach((b, j) => b.classList.toggle('lit', j === i));
  if (i < 0) { ui.flash.classList.remove('lit'); return; }
  ui.flash.style.opacity = muted ? 0.25 : 1;
  ui.flash.classList.add('lit');
  clearTimeout(light.t);
  light.t = setTimeout(() => ui.flash.classList.remove('lit'), strong ? 120 : 70);
}

function toggle() { if (isMine()) transport.stop(); else start(); }

export default {
  id: 'metronome',
  title: 'Metronomo',
  short: 'Metronomo',
  icon: ICON,
  mount,
  show() { ui.bpm.set(settings.get('bpm')); },
};
