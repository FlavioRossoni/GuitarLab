// Accordi e ritmiche: giri di accordi con posizioni, schemi di plettrata/arpeggio, capotasto, batteria e basso
import { settings } from './settings.js';
import { transport, guitarNote, strum, bassNote, click, bus, ensureAudio } from './audio.js';
import { STYLES as DRUM_STYLES, clonePattern, playDrumStep } from './drums.js';
import { pcName, mod12 } from './theory.js';
import { bestVoicing, sounding, diagramSVG, chordName, SUFFIX } from './chordlib.js';
import { el, options, bpmControl, keepAwake } from './util.js';

const ICON = '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="1.5" d="M9.7 3v18M14.3 3v18M5 8h14M5 12.5h14"/><circle cx="12" cy="10.2" r="1.6" fill="currentColor"/><circle cx="16.7" cy="14.8" r="1.6" fill="currentColor"/></svg>';

// ---------- progressioni (gradi in semitoni dalla tonica, qualità) ----------
export const PROGRESSIONS = {
  pop: { label: 'Pop I–V–vi–IV', minor: false, bars: [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']] },
  fifties: { label: "Anni '50 I–vi–IV–V", minor: false, bars: [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']] },
  rock: { label: 'Rock I–IV–V–IV', minor: false, bars: [[0, 'maj'], [5, 'maj'], [7, 'maj'], [5, 'maj']] },
  folk: { label: 'Folk I–IV–I–V', minor: false, bars: [[0, 'maj'], [5, 'maj'], [0, 'maj'], [7, 'maj']] },
  blues12: { label: 'Blues 12 battute', minor: false, bars: [[0, '7'], [0, '7'], [0, '7'], [0, '7'], [5, '7'], [5, '7'], [0, '7'], [0, '7'], [7, '7'], [5, '7'], [0, '7'], [7, '7']] },
  minorPop: { label: 'Minore i–VI–III–VII', minor: true, bars: [[0, 'min'], [8, 'maj'], [3, 'maj'], [10, 'maj']] },
  andalusian: { label: 'Andalusa i–VII–VI–V', minor: true, bars: [[0, 'min'], [10, 'maj'], [8, 'maj'], [7, 'maj']] },
  iiVI: { label: 'Jazz ii–V–I', minor: false, bars: [[2, 'm7'], [7, '7'], [0, 'maj7'], [0, 'maj7']] },
  iiVIminor: { label: 'Jazz ii–V–i minore', minor: true, bars: [[2, 'm7b5'], [7, '7'], [0, 'm7'], [0, 'm7']] },
  canon: { label: 'Canone I–V–vi–iii–IV–I–IV–V', minor: false, bars: [[0, 'maj'], [7, 'maj'], [9, 'min'], [4, 'min'], [5, 'maj'], [0, 'maj'], [5, 'maj'], [7, 'maj']] },
  funkVamp: { label: 'Vamp funk i7–IV7', minor: true, bars: [[0, 'm7'], [5, '7']] },
};

// ---------- ritmiche: [step, colpo, intensità] su 16 sedicesimi ----------
// D giù (tutte le corde) · d giù (corde alte) · U su · X stoppato · K staccato · B basso · A basso alternato
// 1..4 singola corda (1 = Mi cantino) · P power chord stoppato col palmo · S5/S6/S7 bicordi dello shuffle
export const STRUMS = {
  pop: { label: 'Pop (giù, giù-su, su-giù-su)', drum: 'pop', bpm: 96, ev: [[0, 'D', 1], [4, 'D', 0.85], [6, 'U', 0.7], [10, 'U', 0.7], [12, 'D', 0.85], [14, 'U', 0.7]] },
  eighths: { label: 'Ottavi in giù', drum: 'rock', bpm: 110, ev: [0, 2, 4, 6, 8, 10, 12, 14].map((s) => [s, 'D', s % 4 ? 0.7 : 0.95]) },
  ballad: { label: 'Ballata arpeggiata (fingerpicking)', drum: 'pop', bpm: 72, ev: [[0, 'B', 1], [2, '3', 0.7], [4, '2', 0.7], [6, '1', 0.75], [8, 'A', 0.85], [10, '3', 0.7], [12, '2', 0.7], [14, '1', 0.7]] },
  folk: { label: 'Folk / country (basso alternato)', drum: 'pop', bpm: 110, ev: [[0, 'B', 1], [4, 'd', 0.8], [8, 'A', 0.9], [12, 'd', 0.8], [14, 'U', 0.6]] },
  power: { label: 'Rock con power chord', drum: 'rock', bpm: 120, power: true, ev: [[0, 'D', 1], [2, 'P', 0.8], [4, 'P', 0.8], [6, 'P', 0.8], [8, 'D', 1], [10, 'P', 0.8], [12, 'P', 0.8], [14, 'P', 0.8]] },
  shuffle: { label: 'Shuffle blues (5-6-♭7)', drum: 'shuffle', bpm: 95, ev: [[0, 'S5', 1], [2, 'S5', 0.8], [4, 'S6', 1], [6, 'S6', 0.8], [8, 'S7', 1], [10, 'S7', 0.8], [12, 'S6', 1], [14, 'S6', 0.8]] },
  reggae: { label: 'Reggae (in levare)', drum: 'reggae', bpm: 76, ev: [[4, 'K', 0.9], [12, 'K', 0.9]] },
  funk: { label: 'Funk (sedicesimi stoppati)', drum: 'funk', bpm: 96, ev: [[0, 'D', 1], [1, 'X', 0.5], [2, 'X', 0.6], [3, 'U', 0.75], [4, 'X', 0.6], [5, 'X', 0.5], [6, 'D', 0.9], [7, 'X', 0.5], [8, 'X', 0.6], [9, 'X', 0.5], [10, 'U', 0.8], [11, 'X', 0.5], [12, 'D', 0.9], [13, 'X', 0.5], [14, 'X', 0.6], [15, 'U', 0.75]] },
  bossa: { label: 'Bossa nova', drum: 'bossa', bpm: 130, ev: [[0, 'B', 1], [3, 'K', 0.75], [6, 'K', 0.75], [8, 'A', 0.9], [10, 'K', 0.75], [13, 'K', 0.75]] },
  jazz: { label: 'Jazz (quattro in battuta)', drum: 'jazz', bpm: 120, ev: [[0, 'K', 0.95], [4, 'K', 0.8], [8, 'K', 0.9], [12, 'K', 0.8]] },
};

const SYMBOL = { D: '↓', d: '↓', U: '↑', X: '×', K: '•', B: 'B', A: 'A', 1: '1', 2: '2', 3: '3', 4: '4', P: 'P', S5: '5', S6: '6', S7: '♭7' };
const SYMBOL_NAME = { D: 'giù su tutte le corde', d: 'giù sulle corde alte', U: 'su', X: 'stoppato', K: 'staccato', B: 'basso (fondamentale)', A: 'basso alternato', 1: 'corda 1', 2: 'corda 2', 3: 'corda 3', 4: 'corda 4', P: 'power chord col palmo', S5: 'bicordo fondamentale + 5ª', S6: 'bicordo fondamentale + 6ª', S7: 'bicordo fondamentale + ♭7' };
const COUNT = ['1', '', 'e', '', '2', '', 'e', '', '3', '', 'e', '', '4', '', 'e', ''];

// ---------- personalizzazioni salvate ----------
const CKEY = 'guitarlab.custom.v1';
let custom = { progs: {}, strums: {} };
try { custom = { progs: {}, strums: {}, ...JSON.parse(localStorage.getItem(CKEY) || '{}') }; } catch (e) { /* vuoto */ }
const saveCustom = () => { try { localStorage.setItem(CKEY, JSON.stringify(custom)); } catch (e) { /* pieno */ } };
function registerCustom() {
  for (const k of Object.keys(PROGRESSIONS)) if (k.startsWith('cp_')) delete PROGRESSIONS[k];
  for (const k of Object.keys(STRUMS)) if (k.startsWith('cs_')) delete STRUMS[k];
  for (const [id, p] of Object.entries(custom.progs)) PROGRESSIONS['cp_' + id] = { ...p, label: '★ ' + p.label, custom: id };
  for (const [id, st] of Object.entries(custom.strums)) STRUMS['cs_' + id] = { ...st, label: '★ ' + st.label, custom: id };
}
registerCustom();

const useFlats = (keyPc, minor) => (minor ? [2, 7, 0, 5, 10, 3].includes(keyPc) : [5, 10, 3, 8, 1].includes(keyPc));

// ---------- stato e interfaccia ----------
let ui = {};
let state = { key: 7, prog: 'pop', style: 'pop', capo: 0, guitarOn: true, drumsOn: true, bassOn: true, countIn: true };
let bpm;
let drumPattern = clonePattern('pop');
let bars = [];

function buildBars() {
  const prog = PROGRESSIONS[state.prog];
  const st = STRUMS[state.style];
  bars = prog.bars.map(([deg, q]) => {
    const pc = mod12(state.key + deg);
    const shapePc = mod12(pc - state.capo);           // con il capotasto si usano le forme di un'altra tonalità
    const v = bestVoicing(shapePc, st.power ? '5' : q);
    return { pc, q, shapePc, v };
  });
}

function mount(root) {
  bpm = STRUMS[state.style].bpm;
  ui.key = el('select', { 'aria-label': 'Tonalità' });
  ui.prog = el('select', { 'aria-label': 'Giro di accordi' });
  ui.style = el('select', { 'aria-label': 'Ritmica' });
  ui.capo = el('select', { 'aria-label': 'Capotasto' });
  ui.tone = el('select', { 'aria-label': 'Suono' });
  options(ui.capo, [[0, 'Nessuno'], ...[1, 2, 3, 4, 5, 6, 7].map((n) => [n, `${n}° tasto`])], 0);
  options(ui.tone, [['acoustic', 'Chitarra acustica'], ['electric', 'Elettrica pulita'], ['dist', 'Elettrica distorta']], settings.get('guitarTone'));
  fillSelects();
  ui.key.addEventListener('change', () => { state.key = Number(ui.key.value); rebuild(); renderProgEditor(); });
  ui.prog.addEventListener('change', () => { state.prog = ui.prog.value; rebuild(); });
  ui.style.addEventListener('change', () => selectStyle(ui.style.value, true));
  ui.capo.addEventListener('change', () => { state.capo = Number(ui.capo.value); rebuild(); });
  ui.tone.addEventListener('change', () => settings.set('guitarTone', ui.tone.value));

  ui.bpm = bpmControl({ value: bpm, min: 40, max: 240, onChange: (v) => { bpm = v; if (isMine()) transport.bpm = v; } });
  ui.play = el('button', { class: 'btn big primary', onclick: toggle }, '▶ Suona');
  ui.chart = el('div', { class: 'prog' });
  ui.status = el('span', { class: 'hint' });
  ui.capoNote = el('p', { class: 'hint' });
  ui.diagrams = el('div', { class: 'diagrams' });
  ui.pattern = el('div', { class: 'strum' });
  ui.legend = el('p', { class: 'hint' });

  const check = (k, label) => {
    const c = el('input', { type: 'checkbox', checked: state[k] });
    c.addEventListener('change', () => { state[k] = c.checked; });
    return el('label', { class: 'inline' }, c, label);
  };
  const vol = (name, value) => {
    const r = el('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value });
    r.addEventListener('input', () => { if (bus[name]) bus[name].gain.value = Number(r.value); });
    ui['vol_' + name] = r;
    return r;
  };

  root.append(
    el('div', { class: 'card' },
      el('div', { class: 'grid2' },
        el('label', {}, 'Tonalità', ui.key),
        el('label', {}, 'Ritmica', ui.style)),
      el('label', { style: 'margin-top:10px' }, 'Giro di accordi', ui.prog),
      el('div', { class: 'grid2', style: 'margin-top:10px' },
        el('label', {}, 'Capotasto', ui.capo),
        el('label', {}, 'Suono', ui.tone))),
    el('div', { class: 'card' }, ui.bpm.root),
    ui.play,
    el('div', { class: 'card' },
      el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' },
        el('h3', { style: 'margin:0;flex:0 1 auto' }, 'Giro di accordi'), ui.status),
      ui.chart),
    el('div', { class: 'card' }, el('h3', {}, 'Posizioni degli accordi'), ui.capoNote, ui.diagrams,
      el('p', { class: 'hint' }, 'Corde verticali (la 6ª, Mi grave, a sinistra), tasti orizzontali. ● dita, ○ corda a vuoto, × corda da non suonare; il pallino colorato è la fondamentale. Il numero a destra è il tasto di partenza.')),
    el('div', { class: 'card' }, el('h3', {}, 'Schema della ritmica'), ui.pattern, ui.legend),
    el('div', { class: 'card' }, el('h3', {}, 'Mixer e opzioni'),
      check('guitarOn', 'Chitarra (spegnila per suonare tu)'),
      check('bassOn', 'Basso di accompagnamento'),
      check('drumsOn', 'Batteria'),
      check('countIn', 'Conteggio iniziale (1 battuta)'),
      el('div', { class: 'grid2', style: 'margin-top:10px' },
        el('label', {}, 'Vol. chitarra', vol('guitar', 0.9)),
        el('label', {}, 'Vol. basso', vol('bass', 0.7)),
        el('label', {}, 'Vol. batteria', vol('drums', 0.8)))),
    buildProgEditor(),
    buildStrumEditor(),
  );
  rebuild();
  renderProgEditor();
  renderStrumEditor();
  settings.onChange((k, v) => {
    if (k === 'notation') { fillSelects(); rebuild(); renderProgEditor(); }
    if (k === 'guitarTone') ui.tone.value = v;
  });
}

function fillSelects() {
  const minor = PROGRESSIONS[state.prog].minor;
  options(ui.key, Array.from({ length: 12 }, (_, pc) => [pc, pcName(pc, useFlats(pc, minor)) + (minor ? ' minore' : ' maggiore')]), state.key);
  options(ui.prog, Object.entries(PROGRESSIONS).map(([k, p]) => [k, p.label]), state.prog);
  options(ui.style, Object.entries(STRUMS).map(([k, s]) => [k, s.label]), state.style);
}

function selectStyle(k, setBpm = false) {
  state.style = k;
  const s = STRUMS[k];
  drumPattern = clonePattern(s.drum);
  if (setBpm) ui.bpm.set(s.bpm);
  if (isMine()) transport.swing = DRUM_STYLES[s.drum].swing;
  fillSelects(); rebuild();
}
function selectProg(k) { state.prog = k; fillSelects(); rebuild(); }

function rebuild() {
  const minor = PROGRESSIONS[state.prog].minor;
  [...ui.key.options].forEach((o) => { o.textContent = pcName(Number(o.value), useFlats(Number(o.value), minor)) + (minor ? ' minore' : ' maggiore'); });
  buildBars();
  const flats = useFlats(state.key, minor);
  const st = STRUMS[state.style];
  const label = (b) => chordName(b.pc, st.power ? '5' : b.q, flats);
  ui.chart.replaceChildren(...bars.map((b, i) => el('div', { class: 'bar', 'data-bar': i }, label(b))));

  // un diagramma per ogni accordo diverso del giro
  const seen = new Map();
  bars.forEach((b, i) => { const k = b.pc + ':' + b.q; if (!seen.has(k)) seen.set(k, { b, bars: [i] }); else seen.get(k).bars.push(i); });
  ui.diagrams.replaceChildren(...[...seen.values()].map(({ b, bars: idx }) => {
    const name = state.capo ? `${label(b)} (forma ${chordName(b.shapePc, st.power ? '5' : b.q, flats)})` : label(b);
    const d = el('button', { class: 'diagram', 'data-bars': idx.join(','), title: 'Ascolta ' + label(b), onclick: () => preview(b) });
    d.innerHTML = diagramSVG(b.v, { name: state.capo ? chordName(b.shapePc, st.power ? '5' : b.q, flats) : label(b), rootPc: b.shapePc });
    d.append(el('span', { class: 'diagram-label' }, state.capo ? `suona ${label(b)}` : b.v.label));
    return d;
  }));
  ui.capoNote.textContent = state.capo
    ? `Capotasto al ${state.capo}° tasto: le posizioni sono contate dal capotasto. Suoni in ${pcName(state.key, flats)}${minor ? ' minore' : ''} con le forme di ${pcName(mod12(state.key - state.capo), flats)}${minor ? ' minore' : ''}.`
    : '';
  ui.capoNote.hidden = !state.capo;

  // schema della ritmica
  const evs = Object.fromEntries(st.ev.map(([s, tok, v]) => [s, [tok, v]]));
  ui.pattern.replaceChildren(...Array.from({ length: 16 }, (_, s) => {
    const e = evs[s];
    return el('div', { class: 'sc' + (s % 4 === 0 ? ' beat' : '') + (e ? ' on' : '') + (e && e[0] === 'd' ? ' light' : '') + (e && e[1] >= 0.95 ? ' acc' : ''), 'data-step': s },
      el('span', { class: 'sym' }, e ? SYMBOL[e[0]] : ''), el('span', { class: 'cnt' }, COUNT[s]));
  }));
  const used = [...new Set(st.ev.map((e) => e[1]))];
  ui.legend.textContent = used.map((t) => `${SYMBOL[t]} = ${SYMBOL_NAME[t]}`).join(' · ');
}

const isMine = () => transport.owner === 'chords';

async function preview(b) {
  const ctx = await ensureAudio();
  const ns = sounding(b.v, state.capo).map((n) => n.midi);
  strum(ctx.currentTime + 0.03, ns, { dur: 2, vel: 0.85 });
}

// esegue un colpo della ritmica sull'accordo della battuta
function playToken(tok, vel, t, len, b) {
  const st = STRUMS[state.style];
  const notes = sounding(b.v, state.capo);
  const midis = notes.map((n) => n.midi);
  const top = (k) => midis.slice(-k);
  const dur = Math.max(0.12, len);
  switch (tok) {
    case 'D': strum(t, midis, { dur, vel }); break;
    case 'd': strum(t, top(4), { dur, vel }); break;
    case 'U': strum(t, top(3), { dir: 'up', dur, vel, spread: 0.008 }); break;
    case 'X': strum(t, top(5), { dur: 0.09, vel: vel * 0.9, mute: true, spread: 0.006 }); break;
    case 'K': strum(t, top(4), { dur: Math.min(dur, 0.16), vel, spread: 0.006 }); break;
    case 'B': if (midis.length) guitarNote(t, midis[0], dur, vel); break;
    case 'A': if (midis.length > 1) guitarNote(t, midis[1], dur, vel); break;
    case 'P': strum(t, midis.slice(0, 3), { dur: 0.16, vel, spread: 0.004 }); break;
    case 'S5': case 'S6': case 'S7': {
      const r6 = mod12(b.pc - 4 - state.capo);
      const root = r6 <= 7 ? 40 + r6 + state.capo : 45 + mod12(b.pc - 9 - state.capo) + state.capo;
      const iv = { S5: 7, S6: 9, S7: 10 }[tok];
      strum(t, [root, root + iv], { dur, vel, spread: 0.004 });
      break;
    }
    default: {
      const n = notes.find((x) => String(x.string) === tok);
      if (n) guitarNote(t, n.midi, dur, vel);
    }
  }
  return st;
}

// durata di ogni colpo: fino al colpo successivo (ricalcolata se la ritmica cambia mentre suona)
let mapCache = { st: null };
function stepMap(st) {
  if (mapCache.st === st) return mapCache;
  const evs = [...st.ev].sort((a, b) => a[0] - b[0]);
  const lenAt = {};
  evs.forEach((e, i) => { lenAt[e[0]] = (i + 1 < evs.length ? evs[i + 1][0] : 16 + evs[0][0]) - e[0]; });
  mapCache = { st, lenAt, byStep: Object.fromEntries(evs.map((e) => [e[0], e])) };
  return mapCache;
}

async function start() {
  await ensureAudio();
  for (const n of ['guitar', 'bass', 'drums']) if (bus[n]) bus[n].gain.value = Number(ui['vol_' + n].value);
  transport.bpm = bpm;
  const st = STRUMS[state.style];
  const countIn = state.countIn ? 16 : 0;
  let lastBar = -1;
  await transport.start('chords', {
    spb: 4,
    swing: DRUM_STYLES[st.drum].swing,
    label: () => `${(STRUMS[state.style] || {}).label || ''} – ${(PROGRESSIONS[state.prog] || {}).label || ''}`.replace(/[★✎] /g, ''),
    onStep: (step, t) => {
      if (step < countIn) {
        if (step % 4 === 0) {
          click(t, step === 0 ? 2 : 1, 'wood');
          transport.visual(t, () => { ui.status.textContent = `Conteggio… ${step / 4 + 1}`; });
        }
        return;
      }
      const s = step - countIn;
      const nBars = bars.length;
      const barAbs = Math.floor(s / 16), bar = barAbs % nBars, sst = s % 16, loop = Math.floor(barAbs / nBars);
      const stepDur = 60 / transport.bpm / 4;
      const b = bars[bar];
      if (state.drumsOn) playDrumStep(drumPattern, sst, t, nBars > 1 ? bar === nBars - 1 : barAbs % 4 === 3);
      const { byStep, lenAt } = stepMap(STRUMS[state.style]);
      const e = byStep[sst];
      if (state.guitarOn && e) playToken(e[1], e[2], t, lenAt[sst] * stepDur * 0.98, b);
      if (state.bassOn && (sst === 0 || sst === 8)) {
        const rootM = 28 + mod12(b.pc - 4);
        bassNote(t, sst === 0 ? rootM : rootM + 7, stepDur * 7.5, sst === 0 ? 0.9 : 0.75);
      }
      transport.visual(t, () => {
        if (bar !== lastBar) {
          ui.chart.querySelectorAll('.bar').forEach((x) => x.classList.toggle('now', Number(x.dataset.bar) === bar));
          ui.diagrams.querySelectorAll('.diagram').forEach((d) => d.classList.toggle('now', d.dataset.bars.split(',').includes(String(bar))));
          lastBar = bar;
        }
        ui.pattern.querySelectorAll('.sc.play').forEach((c) => c.classList.remove('play'));
        const c = ui.pattern.querySelector(`.sc[data-step="${sst}"]`); if (c) c.classList.add('play');
        if (sst === 0) ui.status.textContent = `Giro ${loop + 1} · battuta ${bar + 1}/${nBars}`;
      });
    },
    onStop: () => {
      ui.play.textContent = '▶ Suona'; ui.play.classList.add('primary');
      ui.chart.querySelectorAll('.bar.now').forEach((x) => x.classList.remove('now'));
      ui.diagrams.querySelectorAll('.diagram.now').forEach((x) => x.classList.remove('now'));
      ui.pattern.querySelectorAll('.sc.play').forEach((c) => c.classList.remove('play'));
      ui.status.textContent = '';
      keepAwake(false);
    },
  });
  ui.play.textContent = '■ Ferma'; ui.play.classList.remove('primary');
  keepAwake(true);
}

function toggle() { if (isMine()) transport.stop(); else start(); }

// ---------- editor: giri di accordi ----------
const DEGREES = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
const QUALS = [['maj', 'maggiore'], ['min', 'minore'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'], ['m7b5', 'm7b5'], ['dim7', 'dim7'], ['sus2', 'sus2'], ['sus4', 'sus4'], ['6', '6'], ['m6', 'm6'], ['9', '9'], ['add9', 'add9']];
const TOKENS = [['D', '↓ Giù'], ['d', '↓ Giù alte'], ['U', '↑ Su'], ['X', '× Stopp.'], ['K', '• Stacc.'], ['B', 'Basso'], ['A', 'Basso alt.'], ['3', 'Corda 3'], ['2', 'Corda 2'], ['1', 'Corda 1']];
const ed = {
  prog: { name: '', minor: false, bars: [[0, 'maj'], [5, 'maj'], [7, 'maj'], [0, 'maj']], editing: null },
  strum: { name: '', drum: 'pop', grid: Array(16).fill(null), editing: null },
};
const flash = (node, text) => { node.textContent = text; clearTimeout(node._t); node._t = setTimeout(() => { node.textContent = ''; }, 4000); };

function buildProgEditor() {
  ui.pe = {};
  ui.pe.name = el('input', { type: 'text', class: 'text', placeholder: 'Nome del giro (es. Strofa del brano)' });
  ui.pe.name.addEventListener('input', () => { ed.prog.name = ui.pe.name.value; });
  ui.pe.minor = el('input', { type: 'checkbox' });
  ui.pe.minor.addEventListener('change', () => { ed.prog.minor = ui.pe.minor.checked; progChanged(); });
  ui.pe.bars = el('div', { class: 'ed-bars' });
  ui.pe.preview = el('div', { class: 'ed-preview' });
  ui.pe.msg = el('span', { class: 'hint' });
  ui.pe.del = el('button', { class: 'btn', onclick: deleteProg }, '🗑 Elimina');
  return el('details', { class: 'card editor' },
    el('summary', {}, '✎ Crea il tuo giro di accordi'),
    el('p', { class: 'hint' }, 'Un accordo per battuta, scritto in gradi: il giro si trasporta da solo in qualsiasi tonalità. Per un accordo che dura 2 battute, ripetilo.'),
    ui.pe.name,
    el('label', { class: 'inline', style: 'margin-top:8px' }, ui.pe.minor, 'Tonalità minore (per i nomi della tonalità)'),
    ui.pe.bars, ui.pe.preview,
    el('div', { class: 'row', style: 'margin-top:10px' },
      el('button', { class: 'btn', onclick: () => { ed.prog.bars.push([...ed.prog.bars[ed.prog.bars.length - 1]]); progChanged(); } }, '+ Battuta'),
      el('button', { class: 'btn', onclick: copyProg }, '⧉ Copia il giro selezionato')),
    el('div', { class: 'row', style: 'margin-top:8px' },
      el('button', { class: 'btn', onclick: tryProg }, '▶ Prova'),
      el('button', { class: 'btn primary', onclick: saveProg }, '💾 Salva'),
      ui.pe.del),
    ui.pe.msg);
}
function renderProgEditor() {
  if (!ui.pe) return;
  const flats = useFlats(state.key, ed.prog.minor);
  ui.pe.name.value = ed.prog.name;
  ui.pe.minor.checked = ed.prog.minor;
  ui.pe.bars.replaceChildren(...ed.prog.bars.map(([deg, q], i) => {
    const d = el('select', { 'aria-label': `Grado battuta ${i + 1}` });
    options(d, DEGREES.map((r, sem) => [sem, `${r} · ${pcName(state.key + sem, flats)}`]), deg);
    d.addEventListener('change', () => { ed.prog.bars[i][0] = Number(d.value); progChanged(); });
    const qs = el('select', { 'aria-label': `Tipo accordo battuta ${i + 1}` });
    options(qs, QUALS, q);
    qs.addEventListener('change', () => { ed.prog.bars[i][1] = qs.value; progChanged(); });
    return el('div', { class: 'ed-bar' }, el('span', { class: 'ed-num' }, String(i + 1)), d, qs,
      el('button', { class: 'icon-btn', 'aria-label': 'Rimuovi battuta', disabled: ed.prog.bars.length < 2, onclick: () => { ed.prog.bars.splice(i, 1); progChanged(); } }, '✕'));
  }));
  ui.pe.preview.textContent = ed.prog.bars.map(([deg, q]) => pcName(state.key + deg, flats) + (SUFFIX[q] ?? '')).join('  |  ');
  ui.pe.del.hidden = !ed.prog.editing;
}
function registerDraftProg() { PROGRESSIONS.__draft = { label: '✎ Bozza del giro (non salvata)', minor: ed.prog.minor, bars: ed.prog.bars.map((b) => [...b]) }; }
function progChanged() { if (state.prog === '__draft') { registerDraftProg(); rebuild(); } renderProgEditor(); }
function copyProg() {
  const p = PROGRESSIONS[state.prog];
  if (!p || state.prog === '__draft') return;
  ed.prog = { name: p.custom ? custom.progs[p.custom].label : p.label + ' (mio)', minor: p.minor, bars: p.bars.map((b) => [...b]), editing: p.custom || null };
  renderProgEditor();
}
function tryProg() { registerDraftProg(); selectProg('__draft'); if (!isMine()) start(); }
function saveProg() {
  const id = ed.prog.editing || Date.now().toString(36);
  const label = (ed.prog.name || '').trim() || `Il mio giro ${Object.keys(custom.progs).length + 1}`;
  custom.progs[id] = { label, minor: ed.prog.minor, bars: ed.prog.bars.map((b) => [...b]) };
  saveCustom(); registerCustom(); delete PROGRESSIONS.__draft;
  ed.prog.editing = id; ed.prog.name = label;
  selectProg('cp_' + id); renderProgEditor();
  flash(ui.pe.msg, `Salvato come “${label}” ✓`);
}
function deleteProg() {
  const id = ed.prog.editing;
  if (!id || !confirm(`Eliminare il giro “${custom.progs[id].label}”?`)) return;
  delete custom.progs[id]; saveCustom(); registerCustom();
  ed.prog.editing = null;
  if (!PROGRESSIONS[state.prog]) selectProg('pop'); else fillSelects();
  renderProgEditor(); flash(ui.pe.msg, 'Eliminato.');
}

// ---------- editor: ritmiche ----------
const VCH = (v) => (v >= 0.95 ? 'X' : v < 0.6 ? 'o' : 'x');
const CHV = { X: 1, x: 0.8, o: 0.45 };
function buildStrumEditor() {
  ui.se = {};
  ui.se.name = el('input', { type: 'text', class: 'text', placeholder: 'Nome della ritmica (es. Strofa folk)' });
  ui.se.name.addEventListener('input', () => { ed.strum.name = ui.se.name.value; });
  ui.se.drum = el('select', { 'aria-label': 'Batteria abbinata' });
  options(ui.se.drum, Object.entries(DRUM_STYLES).map(([k, d]) => [k, d.label]), ed.strum.drum);
  ui.se.drum.addEventListener('change', () => { ed.strum.drum = ui.se.drum.value; strumChanged(true); });
  ui.se.grid = el('div', { class: 'seq line-grid' });
  ui.se.msg = el('span', { class: 'hint' });
  ui.se.del = el('button', { class: 'btn', onclick: deleteStrum }, '🗑 Elimina');
  return el('details', { class: 'card editor' },
    el('summary', {}, '✎ Crea la tua ritmica'),
    el('p', { class: 'hint' }, 'Una battuta in sedicesimi. Ogni riga è un tipo di colpo: pennata giù o su, stoppato, staccato, basso o singole corde per gli arpeggi. Tocca: colpo → accento → leggero → vuoto. Ogni colpo suona fino al successivo.'),
    ui.se.name,
    el('label', { style: 'margin-top:8px' }, 'Batteria abbinata', ui.se.drum),
    ui.se.grid,
    el('div', { class: 'row', style: 'margin-top:10px' },
      el('button', { class: 'btn', onclick: copyStrum }, '⧉ Copia la ritmica selezionata'),
      el('button', { class: 'btn', onclick: () => { ed.strum.grid = Array(16).fill(null); strumChanged(); } }, 'Svuota')),
    el('div', { class: 'row', style: 'margin-top:8px' },
      el('button', { class: 'btn', onclick: tryStrum }, '▶ Prova'),
      el('button', { class: 'btn primary', onclick: saveStrum }, '💾 Salva'),
      ui.se.del),
    ui.se.msg);
}
function renderStrumEditor() {
  if (!ui.se) return;
  ui.se.name.value = ed.strum.name;
  ui.se.drum.value = ed.strum.drum;
  ui.se.grid.replaceChildren(...TOKENS.map(([tok, name]) => el('div', { class: 'seq-row' },
    el('span', { class: 'name' }, name),
    ed.strum.grid.map((n, st) => el('button', {
      class: 'cell ' + (n && n.tok === tok ? n.v : ''), 'aria-label': `${name} step ${st + 1}`,
      onclick: () => {
        const cur = ed.strum.grid[st];
        if (cur && cur.tok === tok) { const next = { x: 'X', X: 'o', o: null }[cur.v]; ed.strum.grid[st] = next ? { tok, v: next } : null; }
        else ed.strum.grid[st] = { tok, v: 'x' };
        strumChanged();
      },
    })))));
  ui.se.del.hidden = !ed.strum.editing;
}
const strumToEv = () => ed.strum.grid.map((n, i) => (n ? [i, n.tok, CHV[n.v]] : null)).filter(Boolean);
function registerDraftStrum() { STRUMS.__draft = { label: '✎ Bozza della ritmica (non salvata)', drum: ed.strum.drum, bpm, ev: strumToEv() }; }
function strumChanged(drumChanged = false) {
  if (state.style === '__draft') {
    registerDraftStrum();
    if (drumChanged) { drumPattern = clonePattern(ed.strum.drum); if (isMine()) transport.swing = DRUM_STYLES[ed.strum.drum].swing; }
    rebuild();
  }
  renderStrumEditor();
}
function copyStrum() {
  const s = STRUMS[state.style];
  if (!s || state.style === '__draft') return;
  const allowed = new Set(TOKENS.map((t) => t[0]));
  const grid = Array(16).fill(null);
  s.ev.forEach(([st, tok, v]) => { grid[st] = { tok: allowed.has(tok) ? tok : 'D', v: VCH(v) }; });
  ed.strum = { name: s.custom ? custom.strums[s.custom].label : s.label + ' (mia)', drum: s.drum, grid, editing: s.custom || null };
  renderStrumEditor();
}
function tryStrum() {
  if (!strumToEv().length) { flash(ui.se.msg, 'Aggiungi almeno un colpo.'); return; }
  registerDraftStrum(); selectStyle('__draft');
  if (!isMine()) start();
}
function saveStrum() {
  const ev = strumToEv();
  if (!ev.length) { flash(ui.se.msg, 'Aggiungi almeno un colpo.'); return; }
  const id = ed.strum.editing || Date.now().toString(36);
  const label = (ed.strum.name || '').trim() || `La mia ritmica ${Object.keys(custom.strums).length + 1}`;
  custom.strums[id] = { label, drum: ed.strum.drum, bpm, ev };
  saveCustom(); registerCustom(); delete STRUMS.__draft;
  ed.strum.editing = id; ed.strum.name = label;
  selectStyle('cs_' + id); renderStrumEditor();
  flash(ui.se.msg, `Salvata come “${label}” ✓`);
}
function deleteStrum() {
  const id = ed.strum.editing;
  if (!id || !confirm(`Eliminare la ritmica “${custom.strums[id].label}”?`)) return;
  delete custom.strums[id]; saveCustom(); registerCustom();
  ed.strum.editing = null;
  if (!STRUMS[state.style]) selectStyle('pop', true); else fillSelects();
  renderStrumEditor(); flash(ui.se.msg, 'Eliminata.');
}

export default {
  id: 'chords',
  title: 'Accordi e ritmiche',
  short: 'Accordi',
  icon: ICON,
  mount,
};
