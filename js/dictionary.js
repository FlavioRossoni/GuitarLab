// Dizionario degli accordi: tutte le posizioni di un accordo, con note, intervalli e ascolto
import { settings } from './settings.js';
import { ensureAudio, strum, guitarNote } from './audio.js';
import { pcName } from './theory.js';
import { QUALITIES, voicings, sounding, diagramSVG, chordName, chordNotes } from './chordlib.js';
import { el, options } from './util.js';
import { logSession } from './diary.js';

const ICON = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path fill="none" stroke="currentColor" stroke-width="2" d="M4 19.5A1.5 1.5 0 0 0 5.5 21H19v-3"/><path stroke="currentColor" stroke-width="1.4" d="M9 6.5v8M12 6.5v8M15 6.5v8M8 9h8"/></svg>';

let ui = {};
let state = { root: 0, q: 'maj' };
let practice = { start: 0, last: 0, count: 0 };

function mount(root) {
  ui.root = el('select', { 'aria-label': 'Fondamentale' });
  ui.q = el('select', { 'aria-label': 'Tipo di accordo' });
  ui.quick = el('div', { class: 'chips' });
  fill();
  options(ui.q, QUALITIES.map(([k, label, suf]) => [k, `${label}${suf ? ' (' + suf + ')' : ''}`]), state.q);
  ui.root.addEventListener('change', () => { state.root = Number(ui.root.value); render(); });
  ui.q.addEventListener('change', () => { state.q = ui.q.value; render(); });
  ui.title = el('div', { class: 'dict-title' });
  ui.notes = el('div', { class: 'chips' });
  ui.list = el('div', { class: 'dict-list' });
  ui.warn = el('p', { class: 'banner', hidden: true });

  root.append(
    el('div', { class: 'card' },
      el('div', { class: 'grid2' }, el('label', {}, 'Fondamentale', ui.root), el('label', {}, 'Tipo di accordo', ui.q)),
      el('h3', { style: 'margin:14px 0 8px' }, 'Accordi più usati'), ui.quick),
    ui.warn,
    el('div', { class: 'card' }, ui.title, ui.notes),
    ui.list,
    el('p', { class: 'hint' }, 'Tocca ▶ per sentire l’accordo strimpellato, “Arpeggio” per sentire le note una alla volta. Le posizioni sono per l’accordatura standard.'),
  );
  render();
  settings.onChange((k) => { if (k === 'notation') { fill(); render(); } if (k === 'tuning') render(); });
}

function fill() {
  options(ui.root, Array.from({ length: 12 }, (_, pc) => [pc, pcName(pc)]), state.root);
  const common = [[0, 'maj'], [2, 'maj'], [4, 'maj'], [5, 'maj'], [7, 'maj'], [9, 'maj'], [11, 'maj'], [9, 'min'], [4, 'min'], [2, 'min'], [11, 'min'], [4, '7'], [9, '7'], [2, '7'], [7, '7']];
  ui.quick.replaceChildren(...common.map(([pc, q]) => el('button', { class: 'chip', onclick: () => { state.root = pc; state.q = q; ui.root.value = pc; ui.q.value = q; render(); } }, chordName(pc, q))));
}

function render() {
  const name = chordName(state.root, state.q);
  ui.title.textContent = name;
  ui.quick.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.textContent === name));
  ui.notes.replaceChildren(...chordNotes(state.root, state.q).map((n) => el('span', { class: 'chip' }, `${pcName(n.pc)} · ${n.iv}`)));
  ui.warn.hidden = settings.get('tuning') === 'std';
  ui.warn.textContent = 'Hai scelto un’accordatura diversa dalla standard: le posizioni mostrate valgono per l’accordatura standard (Mi La Re Sol Si Mi).';
  const vs = voicings(state.root, state.q);
  ui.list.replaceChildren(...vs.map((v) => {
    const box = el('div', { class: 'card dict-item' });
    const d = el('div', { class: 'dict-diagram' });
    d.innerHTML = diagramSVG(v, { name, rootPc: state.root, width: 150 });
    const midis = sounding(v).map((n) => n.midi);
    box.append(d, el('div', { class: 'dict-side' },
      el('b', {}, v.label),
      el('span', { class: 'hint' }, fretText(v)),
      el('div', { class: 'row' },
        el('button', { class: 'btn primary', onclick: () => play(midis, false) }, '▶ Suona'),
        el('button', { class: 'btn', onclick: () => play(midis, true) }, 'Arpeggio'))));
    return box;
  }));
}

// es. "x 3 2 0 1 0" dalla 6ª alla 1ª corda
const fretText = (v) => 'Tasti (6ª→1ª): ' + v.frets.map((f) => (f == null ? '×' : f)).join(' ');

async function play(midis, arp) {
  const ctx = await ensureAudio();
  const t = ctx.currentTime + 0.03;
  if (arp) midis.forEach((m, i) => guitarNote(t + i * 0.28, m, 2.2 - i * 0.2, 0.8));
  else strum(t, midis, { dur: 2.4, vel: 0.85 });
  // il tempo passato a provare accordi va nel diario
  const now = Date.now();
  if (!practice.start || now - practice.last > 3 * 60000) { flush(); practice.start = now; }
  practice.last = now; practice.count++;
}

function flush() {
  if (practice.start && practice.count > 1) logSession({ module: 'dictionary', label: 'Dizionario accordi', seconds: (practice.last - practice.start) / 1000 + 10, start: practice.start });
  practice = { start: 0, last: 0, count: 0 };
}

export default {
  id: 'dictionary',
  title: 'Dizionario accordi',
  short: 'Dizionario',
  desc: 'Tutte le posizioni di un accordo, aperte e barré, con note e intervalli. Tocca per ascoltarle.',
  icon: ICON,
  mount,
  hide: flush,
};
