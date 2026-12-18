// Scale e arpeggi sulla tastiera della chitarra
import { settings } from './settings.js';
import { transport, guitarNote, ensureAudio } from './audio.js';
import { SCALES, INTERVAL_NAMES, pcName, mod12, currentTuning } from './theory.js';
import { el, options, bpmControl } from './util.js';

const ICON = '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="1.5" d="M8 6v12M14 6v12M20 6v12"/><circle cx="11" cy="10" r="1.6" fill="currentColor"/><circle cx="17" cy="14" r="1.6" fill="currentColor"/></svg>';

let ui = {};
let state = { root: 4, scale: 'pentMin', labels: 'note', frets: 15 };
let bpm = 90;

function mount(root) {
  ui.root = el('select', { 'aria-label': 'Tonica' });
  ui.scale = el('select', { 'aria-label': 'Scala' });
  ui.labels = el('select', { 'aria-label': 'Etichette' });
  ui.frets = el('select', { 'aria-label': 'Numero di tasti' });
  fillSelects();
  options(ui.scale, Object.entries(SCALES).map(([k, s]) => [k, s.label]), state.scale);
  options(ui.labels, [['note', 'Nomi delle note'], ['iv', 'Intervalli (1, b3, 5…)'], ['none', 'Solo pallini']], state.labels);
  options(ui.frets, [[12, '12 tasti'], [15, '15 tasti'], [20, '20 tasti'], [24, '24 tasti']], state.frets);
  ui.root.addEventListener('change', () => { state.root = Number(ui.root.value); draw(); });
  ui.scale.addEventListener('change', () => { state.scale = ui.scale.value; draw(); });
  ui.labels.addEventListener('change', () => { state.labels = ui.labels.value; draw(); });
  ui.frets.addEventListener('change', () => { state.frets = Number(ui.frets.value); draw(); });

  ui.board = el('div', { class: 'fretboard-wrap' });
  ui.notes = el('div', { class: 'chips' });
  ui.bpm = bpmControl({ value: bpm, min: 30, max: 240, onChange: (v) => { bpm = v; if (isMine()) transport.bpm = v; } });
  ui.play = el('button', { class: 'btn big primary', onclick: toggle }, '▶ Suona la scala (su e giù)');

  root.append(
    el('div', { class: 'card' },
      el('div', { class: 'grid2' },
        el('label', {}, 'Tonica', ui.root),
        el('label', {}, 'Scala / arpeggio', ui.scale),
        el('label', {}, 'Etichette', ui.labels),
        el('label', {}, 'Tastiera', ui.frets))),
    el('div', { class: 'card' },
      ui.board,
      el('div', { class: 'legend', style: 'margin-top:8px' },
        el('span', {}, el('i', { style: 'background:var(--accent)' }), 'Tonica'),
        el('span', {}, el('i', { style: 'background:#ffd166' }), 'Note della scala'),
        el('span', {}, 'Tocca una nota per ascoltarla · scorri orizzontalmente')),
      el('div', { style: 'margin-top:12px' }, ui.notes)),
    el('div', { class: 'card' }, el('h3', {}, 'Esercizio'), ui.bpm.root),
    ui.play,
  );
  draw();
  settings.onChange((k) => { if (k === 'notation' || k === 'tuning') { fillSelects(); draw(); } });
}

function fillSelects() {
  options(ui.root, Array.from({ length: 12 }, (_, pc) => [pc, pcName(pc)]), state.root);
}

function draw() {
  const tuning = currentTuning().notes;
  const N = state.frets;
  const iv = SCALES[state.scale].iv;
  const inScale = (m) => iv.includes(mod12(m - state.root));

  const W = Math.max(760, N * 52), openW = 40, pad = 16;
  const rowH = 34, H = tuning.length * rowH + 30;
  const boardW = W - openW - pad;
  const xf = (f) => openW + boardW * (1 - Math.pow(2, -f / 12)) / (1 - Math.pow(2, -N / 12));
  const yS = (i) => 14 + (tuning.length - 1 - i) * rowH + rowH / 2; // corda acuta in alto

  let svg = `<svg class="fretboard" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect x="${openW}" y="${yS(tuning.length - 1) - rowH / 2}" width="${boardW}" height="${tuning.length * rowH}" fill="#2a1f17" rx="4"/>`;
  // segnatasti
  const y0 = yS(tuning.length - 1) - rowH / 2, y1 = yS(0) + rowH / 2, ym = (y0 + y1) / 2;
  for (const f of [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]) {
    if (f > N) continue;
    const x = (xf(f - 1) + xf(f)) / 2;
    if (f % 12 === 0) {
      svg += `<circle cx="${x}" cy="${ym - rowH}" r="5" fill="#5a4a3c"/><circle cx="${x}" cy="${ym + rowH}" r="5" fill="#5a4a3c"/>`;
    } else svg += `<circle cx="${x}" cy="${ym}" r="5" fill="#5a4a3c"/>`;
    svg += `<text x="${x}" y="${H - 4}" fill="#9097a6" text-anchor="middle">${f}</text>`;
  }
  // tasti
  for (let f = 0; f <= N; f++) {
    const x = xf(f);
    svg += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="${f === 0 ? '#e8e2d6' : '#8a8f98'}" stroke-width="${f === 0 ? 6 : 2}"/>`;
  }
  // corde
  tuning.forEach((m, i) => {
    const y = yS(i);
    svg += `<line x1="${openW}" y1="${y}" x2="${W - pad}" y2="${y}" stroke="#c9c3b8" stroke-width="${1.2 + (tuning.length - 1 - i) * 0 + (i === 0 ? 2.6 : i === 1 ? 2.1 : i === 2 ? 1.7 : 1.3)}"/>`;
  });
  // note
  tuning.forEach((open, i) => {
    for (let f = 0; f <= N; f++) {
      const m = open + f;
      if (!inScale(m)) continue;
      const x = f === 0 ? openW / 2 : (xf(f - 1) + xf(f)) / 2;
      const y = yS(i);
      const isRoot = mod12(m - state.root) === 0;
      const lab = state.labels === 'note' ? pcName(m) : state.labels === 'iv' ? INTERVAL_NAMES[mod12(m - state.root)] : '';
      svg += `<g class="note" data-midi="${m}"><circle cx="${x}" cy="${y}" r="13" fill="${isRoot ? '#26c6a6' : '#ffd166'}" stroke="#121419" stroke-width="2"/>`;
      svg += `<text x="${x}" y="${y + 4}" text-anchor="middle" fill="#121419" font-size="${lab.length > 2 ? 9 : 11}">${lab}</text></g>`;
    }
  });
  svg += '</svg>';
  ui.board.innerHTML = svg;
  ui.board.querySelectorAll('.note').forEach((g) => g.addEventListener('click', async () => {
    const ctx = await ensureAudio();
    const m = Number(g.dataset.midi);
    guitarNote(ctx.currentTime + 0.01, m, 1.4, 0.9);
    flash(m);
  }));

  ui.notes.replaceChildren(...iv.map((s) => el('span', { class: 'chip' },
    `${pcName(state.root + s)} · ${INTERVAL_NAMES[s]}`)));
}

function flash(m) {
  ui.board.querySelectorAll('.note circle').forEach((c) => c.setAttribute('stroke', '#121419'));
  ui.board.querySelectorAll(`.note[data-midi="${m}"] circle`).forEach((c) => {
    c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', '3');
  });
}

// sequenza: da tonica nel registro grave, due ottave se c'è spazio, su e giù
function scaleSequence() {
  const tuning = currentTuning().notes;
  const lo = Math.min(...tuning);
  const hi = Math.max(...tuning) + state.frets;
  let r = lo + mod12(state.root - lo);
  const iv = SCALES[state.scale].iv;
  const octaves = r + 24 <= hi ? 2 : 1;
  const up = [];
  for (let o = 0; o < octaves; o++) iv.forEach((s) => up.push(r + 12 * o + s));
  up.push(r + 12 * octaves);
  return [...up, ...up.slice(0, -1).reverse()];
}

const isMine = () => transport.owner === 'scales';

async function start() {
  const seq = scaleSequence();
  transport.bpm = bpm;
  await transport.start('scales', {
    spb: 2,
    label: () => `Scala ${SCALES[state.scale].label}`,
    onStep: (step, t) => {
      if (step >= seq.length) { if (step === seq.length + 2) transport.visual(t, () => transport.stop()); return; }
      const m = seq[step];
      guitarNote(t, m, 60 / transport.bpm / 2 * 1.6, step === 0 ? 0.95 : 0.8);
      transport.visual(t, () => flash(m));
    },
    onStop: () => { ui.play.textContent = '▶ Suona la scala (su e giù)'; ui.play.classList.add('primary'); flash(-1); },
  });
  ui.play.textContent = '■ Ferma';
  ui.play.classList.remove('primary');
}

function toggle() { if (isMine()) transport.stop(); else start(); }

export default {
  id: 'scales',
  title: 'Scale e tastiera',
  short: 'Scale',
  desc: 'Scale e arpeggi sulla tastiera interattiva, con esercizio a tempo.',
  icon: ICON,
  mount,
};
