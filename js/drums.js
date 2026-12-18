// Basi ritmiche: drum machine con stili preimpostati e griglia modificabile a 16 step
import { transport, drums as kit, bus, ensureAudio } from './audio.js';
import { el, bpmControl, keepAwake } from './util.js';

const ICON = '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="9" rx="8" ry="3" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M4 9v7c0 1.7 3.6 3 8 3s8-1.3 8-3V9M8 2l3 5M16 2l-3 5"/></svg>';

export const TRACKS = [
  ['kick', 'Cassa'], ['snare', 'Rullante'], ['rim', 'Rim'], ['clap', 'Clap'],
  ['hat', 'Hi-hat'], ['openhat', 'HH aperto'], ['ride', 'Ride'],
];

// X = accento, x = colpo, o = ghost note, . = pausa
export const STYLES = {
  rock: { label: 'Rock', bpm: 110, swing: 0, t: { kick: 'X.......X.x.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' } },
  pop: { label: 'Pop', bpm: 100, swing: 0, t: { kick: 'X......xX.......', snare: '....X.......X...', hat: 'xoxoxoxoxoxoxoxo' } },
  disco: { label: 'Disco', bpm: 120, swing: 0, t: { kick: 'X...X...X...X...', snare: '....X.......X...', hat: 'x...x...x...x...', openhat: '..x...x...x...x.' } },
  funk: { label: 'Funk', bpm: 96, swing: 0.15, t: { kick: 'X.....x...X..x..', snare: '....X..o.o..X..o', hat: 'xoxoxoxoxoxoxoxo' } },
  shuffle: { label: 'Shuffle blues', bpm: 90, swing: 1, t: { kick: 'X.....x.X.....x.', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' } },
  soul: { label: 'Soul / Motown', bpm: 104, swing: 0.1, t: { kick: 'X.....x.X.....x.', snare: '....X.......X...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' } },
  reggae: { label: 'Reggae (one drop)', bpm: 76, swing: 0.4, t: { kick: '........X.......', rim: '........X.......', hat: 'o.x.o.x.o.x.o.x.' } },
  bossa: { label: 'Bossa nova', bpm: 130, swing: 0, t: { kick: 'X..xX..xX..xX..x', rim: 'x..x..x...x..x..', hat: 'o.o.o.o.o.o.o.o.' } },
  hiphop: { label: 'Hip-hop', bpm: 88, swing: 0.35, t: { kick: 'X......x.xX.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.' } },
  metal: { label: 'Metal', bpm: 150, swing: 0, t: { kick: 'xxxxxxxxxxxxxxxx', snare: '....X.......X...', ride: 'X.x.X.x.X.x.X.x.' } },
  jazz: { label: 'Jazz swing', bpm: 140, swing: 1, t: { kick: 'o...o...o...o...', hat: '....x.......x...', ride: 'X...x.x.X...x.x.' } },
  half: { label: 'Half-time', bpm: 140, swing: 0, t: { kick: 'X.....x...x.....', snare: '........X.......', hat: 'x.x.x.x.x.x.x.x.' } },
};

const VEL = { X: 1, x: 0.75, o: 0.3 };

export function clonePattern(style) {
  const t = {};
  for (const [k] of TRACKS) t[k] = (STYLES[style].t[k] || '................').split('');
  return t;
}

// Suona uno step (0..15) di un pattern; con fill=true sostituisce l'ultimo battito con un piccolo fill
export function playDrumStep(tracks, s, t, fill = false) {
  if (fill && s >= 12) {
    const fillSeq = { 12: ['snare', 0.6], 13: ['snare', 0.75], 14: ['tomHi', 0.9], 15: ['tomLo', 1] };
    const [what, v] = fillSeq[s];
    if (what === 'snare') kit.snare(t, v);
    else kit.tom(t, v, what === 'tomHi' ? 150 : 95);
    if (s === 12 && tracks.kick[12] !== '.') kit.kick(t, 0.9);
    return;
  }
  for (const [k] of TRACKS) {
    const c = tracks[k][s];
    if (c && c !== '.') kit[k](t, VEL[c] || 0.75);
  }
}

// ---------- pagina ----------
let ui = {};
let style = 'rock';
let pattern = clonePattern(style);
let swing = STYLES[style].swing;
let fillOn = true;
let bpm;

function mount(root) {
  bpm = STYLES[style].bpm;
  ui.bpm = bpmControl({ value: bpm, onChange: (v) => { bpm = v; if (isMine()) transport.bpm = v; } });
  ui.styles = el('div', { class: 'chips' }, Object.entries(STYLES).map(([k, s]) =>
    el('button', { class: 'chip' + (k === style ? ' on' : ''), 'data-k': k, onclick: () => setStyle(k) }, s.label)));
  ui.play = el('button', { class: 'btn big primary', onclick: toggle }, '▶ Avvia base');
  ui.bar = el('span', { class: 'hint' }, '');
  ui.seq = el('div', { class: 'seq' });

  ui.swing = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: swing });
  ui.swing.addEventListener('input', () => { swing = Number(ui.swing.value); if (isMine()) transport.swing = swing; });
  const fill = el('input', { type: 'checkbox', checked: fillOn });
  fill.addEventListener('change', () => { fillOn = fill.checked; });
  ui.vol = el('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: 0.8 });
  ui.vol.addEventListener('input', () => { if (bus.drums) bus.drums.gain.value = Number(ui.vol.value); });

  root.append(
    el('div', { class: 'card' }, el('h3', {}, 'Stile'), ui.styles),
    el('div', { class: 'card' }, ui.bpm.root),
    ui.play,
    el('div', { class: 'card' },
      el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' },
        el('h3', { style: 'margin:0;flex:0 1 auto' }, 'Pattern – tocca per modificare'), ui.bar),
      ui.seq,
      el('div', { class: 'row', style: 'margin-top:10px' },
        el('button', { class: 'btn', style: 'flex:0 0 auto', onclick: () => setStyle(style) }, '↺ Ripristina'))),
    el('div', { class: 'card' }, el('h3', {}, 'Opzioni'),
      el('label', { class: 'inline' }, fill, 'Fill di batteria ogni 4 battute'),
      el('label', { style: 'margin-top:10px' }, 'Swing (0 = dritto, max = terzinato)', ui.swing),
      el('label', { style: 'margin-top:10px' }, 'Volume batteria', ui.vol)),
  );
  renderSeq();
}

function setStyle(k) {
  style = k;
  pattern = clonePattern(k);
  swing = STYLES[k].swing;
  ui.swing.value = swing;
  ui.bpm.set(STYLES[k].bpm);
  ui.styles.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.k === k));
  if (isMine()) transport.swing = swing;
  renderSeq();
}

function renderSeq() {
  ui.seq.replaceChildren(...TRACKS.map(([k, name]) => el('div', { class: 'seq-row' },
    el('span', { class: 'name' }, name),
    pattern[k].map((c, i) => el('button', {
      class: 'cell ' + (c === '.' ? '' : c), 'data-step': i, 'aria-label': `${name} step ${i + 1}`,
      onclick: (e) => {
        // ciclo: vuoto → colpo → accento → ghost → vuoto
        const next = { '.': 'x', x: 'X', X: 'o', o: '.' }[pattern[k][i]];
        pattern[k][i] = next;
        e.currentTarget.className = 'cell ' + (next === '.' ? '' : next);
      },
    })))));
}

function highlight(step) {
  ui.seq.querySelectorAll('.cell.play').forEach((c) => c.classList.remove('play'));
  if (step >= 0) ui.seq.querySelectorAll(`.cell[data-step="${step}"]`).forEach((c) => c.classList.add('play'));
}

const isMine = () => transport.owner === 'drums';

async function start() {
  await ensureAudio();
  if (bus.drums) bus.drums.gain.value = Number(ui.vol.value);
  transport.bpm = bpm;
  await transport.start('drums', {
    spb: 4,
    label: () => `Base ${STYLES[style].label}`,
    swing,
    onStep: (step, t) => {
      const s = step % 16;
      const bar = Math.floor(step / 16);
      playDrumStep(pattern, s, t, fillOn && bar % 4 === 3);
      transport.visual(t, () => {
        highlight(s);
        if (s === 0) ui.bar.textContent = `Battuta ${(bar % 4) + 1}/4`;
      });
    },
    onStop: () => {
      ui.play.textContent = '▶ Avvia base';
      ui.play.classList.add('primary');
      highlight(-1);
      ui.bar.textContent = '';
      keepAwake(false);
    },
  });
  ui.play.textContent = '■ Ferma';
  ui.play.classList.remove('primary');
  keepAwake(true);
}

function toggle() { if (isMine()) transport.stop(); else start(); }

export default {
  id: 'drums',
  title: 'Basi ritmiche',
  short: 'Batteria',
  icon: ICON,
  mount,
};
