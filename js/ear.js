// Allenamento dell'orecchio: intervalli, accordi, gradi della scala
import { ensureAudio, keyNote, guitarNote, bassNote, bus } from './audio.js';
import { pcName, noteName, mod12 } from './theory.js';
import { el, options } from './util.js';
import { logSession } from './diary.js';

const ICON = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M7 9a5 5 0 1 1 10 0c0 3-3 4-3 7a3 3 0 0 1-6 0"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M10 10a2 2 0 1 1 3 1.7"/></svg>';

const MODES = {
  intervals: {
    label: 'Intervalli',
    items: [
      ['2m', 1, 'Seconda minore'], ['2M', 2, 'Seconda maggiore'], ['3m', 3, 'Terza minore'], ['3M', 4, 'Terza maggiore'],
      ['4', 5, 'Quarta giusta'], ['tt', 6, 'Tritono'], ['5', 7, 'Quinta giusta'], ['6m', 8, 'Sesta minore'],
      ['6M', 9, 'Sesta maggiore'], ['7m', 10, 'Settima minore'], ['7M', 11, 'Settima maggiore'], ['8', 12, 'Ottava'],
    ],
    levels: { 1: ['3m', '3M', '4', '5', '8'], 2: ['2m', '2M', '3m', '3M', '4', '5', '6m', '6M', '8'], 3: null },
  },
  chords: {
    label: 'Accordi',
    items: [
      ['maj', [0, 4, 7], 'Maggiore'], ['min', [0, 3, 7], 'Minore'], ['dim', [0, 3, 6], 'Diminuito'], ['aug', [0, 4, 8], 'Aumentato'],
      ['sus4', [0, 5, 7], 'Sus4'], ['7', [0, 4, 7, 10], 'Settima (dominante)'], ['maj7', [0, 4, 7, 11], 'Maj7'],
      ['m7', [0, 3, 7, 10], 'Minore 7'], ['m7b5', [0, 3, 6, 10], 'Semidiminuito (m7b5)'],
    ],
    levels: { 1: ['maj', 'min'], 2: ['maj', 'min', 'dim', 'aug', '7'], 3: null },
  },
  degrees: {
    label: 'Gradi della scala',
    items: [
      ['1', 0, '1'], ['b2', 1, 'b2'], ['2', 2, '2'], ['b3', 3, 'b3'], ['3', 4, '3'], ['4', 5, '4'],
      ['#4', 6, '#4/b5'], ['5', 7, '5'], ['b6', 8, 'b6'], ['6', 9, '6'], ['b7', 10, 'b7'], ['7', 11, '7'],
    ],
    levels: { 1: ['1', '3', '5'], 2: ['1', '2', '3', '4', '5', '6', '7'], 3: null },
  },
};

const STORE = 'guitarlab.ear.v1';
let stats = {};
try { stats = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { stats = {}; }
const saveStats = () => { try { localStorage.setItem(STORE, JSON.stringify(stats)); } catch (e) { /* */ } };

let state = { mode: 'intervals', level: 1, dir: 'up', sound: 'keys', auto: true };
let q = null; // domanda corrente
let session = { ok: 0, total: 0, streak: 0, best: 0 };
let practice = { start: 0, last: 0, ok: 0, total: 0 };
let ui = {};
let advanceTimer = 0;

function activeItems() {
  const m = MODES[state.mode];
  const ids = m.levels[state.level];
  return ids ? m.items.filter((i) => ids.includes(i[0])) : m.items;
}

function mount(root) {
  ui.modes = el('div', { class: 'chips' }, Object.entries(MODES).map(([k, m]) =>
    el('button', { class: 'chip' + (k === state.mode ? ' on' : ''), 'data-k': k, onclick: () => setMode(k) }, m.label)));
  ui.level = el('select', { 'aria-label': 'Livello' });
  options(ui.level, [[1, 'Facile'], [2, 'Medio'], [3, 'Difficile (tutti)']], state.level);
  ui.level.addEventListener('change', () => { state.level = Number(ui.level.value); renderAnswers(); newQuestion(false); });
  ui.dir = el('select', { 'aria-label': 'Direzione' });
  options(ui.dir, [['up', 'Ascendente'], ['down', 'Discendente'], ['harm', 'Armonico (insieme)'], ['rand', 'Casuale']], state.dir);
  ui.dir.addEventListener('change', () => { state.dir = ui.dir.value; });
  ui.dirWrap = el('label', {}, 'Come suonarli', ui.dir);
  ui.sound = el('select', { 'aria-label': 'Suono' });
  options(ui.sound, [['keys', 'Piano elettrico'], ['guitar', 'Chitarra']], state.sound);
  ui.sound.addEventListener('change', () => { state.sound = ui.sound.value; });
  const auto = el('input', { type: 'checkbox', checked: state.auto });
  auto.addEventListener('change', () => { state.auto = auto.checked; });

  ui.score = el('div', { class: 'stats' });
  ui.feedback = el('div', { class: 'ear-feedback' }, 'Premi “Nuova domanda” e ascolta.');
  ui.answers = el('div', { class: 'answers' });
  ui.play = el('button', { class: 'btn big primary', onclick: () => newQuestion(true) }, '▶ Nuova domanda');
  ui.replay = el('button', { class: 'btn', onclick: () => playQuestion() }, '↻ Riascolta');
  ui.extra = el('button', { class: 'btn', onclick: () => playQuestion(true) }, 'Arpeggiato');
  ui.weak = el('div', { class: 'list' });

  root.append(
    el('div', { class: 'card' }, el('h3', {}, 'Esercizio'), ui.modes,
      el('div', { class: 'grid2', style: 'margin-top:12px' },
        el('label', {}, 'Livello', ui.level), ui.dirWrap,
        el('label', {}, 'Suono', ui.sound)),
      el('label', { class: 'inline', style: 'margin-top:10px' }, auto, 'Vai avanti da solo quando rispondo giusto')),
    el('div', { class: 'card' }, ui.score),
    el('div', { class: 'card' }, ui.feedback,
      el('div', { class: 'row', style: 'margin:10px 0' }, ui.replay, ui.extra),
      ui.answers),
    ui.play,
    el('div', { class: 'card' }, el('h3', {}, 'Le tue percentuali'), ui.weak,
      el('button', { class: 'btn', style: 'margin-top:10px', onclick: resetStats }, 'Azzera statistiche')),
  );
  setMode(state.mode);
}

function setMode(k) {
  flush();
  state.mode = k;
  ui.modes.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.k === k));
  ui.dirWrap.hidden = k !== 'intervals';
  ui.extra.hidden = k !== 'chords';
  session = { ok: 0, total: 0, streak: 0, best: 0 };
  q = null;
  ui.feedback.textContent = k === 'degrees'
    ? 'Senti una cadenza che fissa la tonalità, poi una nota: di che grado si tratta?'
    : 'Premi “Nuova domanda” e ascolta.';
  renderAnswers(); renderScore(); renderWeak();
}

function renderAnswers() {
  ui.answers.replaceChildren(...activeItems().map((it) =>
    el('button', { class: 'btn answer', 'data-id': it[0], disabled: !q || q.answered, onclick: () => answer(it[0]) }, it[2])));
}

function pickWeighted(items) {
  const st = stats[state.mode] || {};
  const w = items.map((it) => { const [c, t] = st[it[0]] || [0, 0]; return 1 + 2 * (1 - (c + 1) / (t + 2)); });
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) { r -= w[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

function newQuestion(play = true) {
  clearTimeout(advanceTimer);
  const items = activeItems();
  let it = pickWeighted(items);
  if (q && items.length > 1 && it[0] === q.item[0] && Math.random() < 0.6) it = pickWeighted(items); // meno ripetizioni
  const low = false;
  const root = 48 + Math.floor(Math.random() * 12);
  let dir = state.dir === 'rand' ? ['up', 'down', 'harm'][Math.floor(Math.random() * 3)] : state.dir;
  q = { item: it, root, dir, answered: false, key: Math.floor(Math.random() * 12) };
  renderAnswers();
  ui.feedback.textContent = 'Ascolta…';
  ui.feedback.className = 'ear-feedback';
  if (play) playQuestion();
}

async function playQuestion(arpeggio = false) {
  if (!q) { newQuestion(true); return; }
  const ctx = await ensureAudio();
  if (bus.tone) bus.tone.gain.value = 1;
  const t = ctx.currentTime + 0.06;
  const low = false;
  const gtr = state.sound === 'guitar';
  const note = (time, m, dur) => (gtr ? guitarNote(time, m, dur + 0.8, 0.9, { kind: 'acoustic', out: bus.tone }) : keyNote(time, m, dur + 0.4));
  if (state.mode === 'intervals') {
    const [a, b] = q.dir === 'down' ? [q.root + q.item[1], q.root] : [q.root, q.root + q.item[1]];
    if (q.dir === 'harm') { note(t, a, 1.4); note(t, b, 1.4); }
    else { note(t, a, 0.7); note(t + 0.8, b, 1.0); }
  } else if (state.mode === 'chords') {
    const ms = q.item[1].map((iv) => (low ? q.root + 12 : q.root) + iv);
    if (arpeggio) ms.forEach((m, i) => note(t + i * 0.35, m, 0.9));
    else if (gtr) ms.forEach((m, i) => guitarNote(t + i * 0.012, m, 2, 0.8, { kind: 'acoustic', out: bus.tone }));
    else ms.forEach((m) => keyNote(t, m, 1.6));
  } else {
    // cadenza I–IV–V–I nella tonalità, poi la nota misteriosa
    const k = 48 + q.key;
    const cad = [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]];
    cad.forEach((ch, i) => {
      ch.forEach((iv) => keyNote(t + i * 0.55, k + iv, 0.5, 0.55));
      bassNote(t + i * 0.55, 28 + mod12(k + ch[0] - 28), 0.5, 0.7, bus.tone);
    });
    const target = k + 12 + q.item[1] - (q.item[1] > 7 ? 12 : 0);
    note(t + cad.length * 0.55 + 0.35, low ? target - 24 : target, 1.2);
  }
}

function answer(id) {
  if (!q || q.answered) return;
  q.answered = true;
  const ok = id === q.item[0];
  const now = Date.now();
  if (!practice.start || now - practice.last > 3 * 60 * 1000) { flush(); practice.start = now; }
  practice.last = now; practice.total++; if (ok) practice.ok++;

  session.total++;
  if (ok) { session.ok++; session.streak++; session.best = Math.max(session.best, session.streak); } else session.streak = 0;
  stats[state.mode] = stats[state.mode] || {};
  const s = stats[state.mode][q.item[0]] || [0, 0];
  stats[state.mode][q.item[0]] = [s[0] + (ok ? 1 : 0), s[1] + 1];
  saveStats();

  ui.answers.querySelectorAll('.answer').forEach((b) => {
    b.disabled = true;
    if (b.dataset.id === q.item[0]) b.classList.add('right');
    else if (b.dataset.id === id) b.classList.add('wrong');
  });
  let detail = '';
  if (state.mode === 'intervals') {
    const [a, b] = q.dir === 'down' ? [q.root + q.item[1], q.root] : [q.root, q.root + q.item[1]];
    detail = ` (${noteName(a)} → ${noteName(b)})`;
  } else if (state.mode === 'chords') detail = ` (${pcName(q.root)})`;
  else detail = ` (in ${pcName(q.key)}: ${pcName(q.key + q.item[1])})`;
  ui.feedback.textContent = (ok ? '✓ Giusto! ' : '✗ Era: ') + q.item[2] + detail;
  ui.feedback.className = 'ear-feedback ' + (ok ? 'good' : 'bad');
  renderScore(); renderWeak();
  if (ok && state.auto) advanceTimer = setTimeout(() => newQuestion(true), 1300);
}

function renderScore() {
  const pct = session.total ? Math.round((session.ok / session.total) * 100) : 0;
  ui.score.replaceChildren(
    el('div', { class: 'stat' }, el('b', {}, `${session.ok}/${session.total}`), el('span', {}, 'giuste')),
    el('div', { class: 'stat' }, el('b', {}, `${pct}%`), el('span', {}, 'precisione')),
    el('div', { class: 'stat' }, el('b', {}, String(session.streak)), el('span', {}, `di fila (record ${session.best})`)),
  );
}

function renderWeak() {
  const st = stats[state.mode] || {};
  const rows = MODES[state.mode].items.filter((it) => st[it[0]]).map((it) => {
    const [c, t] = st[it[0]];
    return { name: it[2], pct: Math.round((c / t) * 100), t };
  }).sort((a, b) => a.pct - b.pct);
  ui.weak.replaceChildren(...(rows.length ? rows.map((r) => el('div', { class: 'hbar-row' },
    el('span', { class: 'hbar-name' }, r.name),
    el('span', { class: 'hbar' + (r.pct < 60 ? ' low' : '') }, el('span', { style: `width:${r.pct}%` })),
    el('span', { class: 'hbar-val' }, `${r.pct}% · ${r.t}`))) : [el('p', { class: 'hint' }, 'Rispondi a qualche domanda: qui vedrai dove sbagli di più. Le domande più difficili per te escono più spesso.')]));
}

function resetStats() {
  if (!confirm('Azzerare le statistiche di questo esercizio?')) return;
  delete stats[state.mode]; saveStats(); renderWeak();
}

// registra nel diario il tempo passato sugli esercizi
function flush() {
  if (practice.start && practice.total) {
    logSession({
      module: 'ear', label: `Orecchio: ${MODES[state.mode].label} (${practice.ok}/${practice.total})`,
      seconds: (practice.last - practice.start) / 1000 + 8, start: practice.start,
    });
  }
  practice = { start: 0, last: 0, ok: 0, total: 0 };
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

export default {
  id: 'ear',
  title: 'Allenamento orecchio',
  short: 'Orecchio',
  desc: 'Riconosci intervalli, accordi e gradi della scala. Le domande sbagliate tornano più spesso.',
  icon: ICON,
  mount,
  hide: flush,
};
