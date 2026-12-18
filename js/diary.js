// Diario di pratica: registra automaticamente il tempo di studio, obiettivo giornaliero, record di BPM, cronometro
import { transport } from './audio.js';
import { el } from './util.js';
import { downloadBlob } from './db.js';

const ICON = '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M8 8h8M8 12h8M8 16h5"/></svg>';

export const MODULE_NAMES = {
  metronome: 'Metronomo', drums: 'Basi ritmiche', chords: 'Accordi e ritmiche', dictionary: 'Dizionario accordi', scales: 'Scale',
  looper: 'Looper', ear: 'Orecchio', slowdown: 'Rallentatore', manual: 'Pratica libera',
};

const KEY = 'guitarlab.diary.v1';
const SW_KEY = 'guitarlab.stopwatch.v1';
let data = { goal: 30, sessions: [] };
try { data = { ...data, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* vuoto */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* pieno */ } };

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const listeners = new Set();
export function onDiaryChange(fn) { listeners.add(fn); }

export function logSession({ module, label, seconds, bpm, note, start }) {
  if (!seconds || seconds < 10) return; // ignora i tentativi brevissimi
  const begin = start || Date.now() - seconds * 1000;
  data.sessions.push({
    id: begin.toString(36) + Math.random().toString(36).slice(2, 6),
    start: begin, day: dayKey(new Date(begin)), module, label: label || MODULE_NAMES[module] || module,
    sec: Math.round(seconds), bpm: bpm || null, note: note || '',
  });
  if (data.sessions.length > 5000) data.sessions.splice(0, data.sessions.length - 5000);
  save();
  listeners.forEach((fn) => fn());
}

transport.onSession((s) => logSession(s));

// ---------- calcoli ----------
const minutesOn = (day) => data.sessions.filter((s) => s.day === day).reduce((a, s) => a + s.sec, 0) / 60;

function lastDays(n) {
  const out = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
    out.push({ key: dayKey(x), date: x, min: minutesOn(dayKey(x)) });
  }
  return out;
}

function streak() {
  const days = new Set(data.sessions.filter((s) => s.sec >= 60).map((s) => s.day));
  const d = new Date();
  let count = 0;
  let cur = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (!days.has(dayKey(cur))) cur.setDate(cur.getDate() - 1); // oggi non è ancora finito
  while (days.has(dayKey(cur))) { count++; cur.setDate(cur.getDate() - 1); }
  return count;
}

const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : m > 0 && m < 1 ? '<1 min' : `${Math.round(m)} min`);
const WD = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

// ---------- interfaccia ----------
let ui = {};
let sw = null; // { start, label }
try { sw = JSON.parse(localStorage.getItem(SW_KEY) || 'null'); } catch (e) { sw = null; }
let swTimer = 0;

function mount(root) {
  ui.today = el('div');
  ui.chart = el('div', { class: 'chart7' });
  ui.chartNote = el('p', { class: 'hint' });
  ui.totals = el('div', { class: 'stats' });
  ui.byModule = el('div', { class: 'list' });
  ui.records = el('div', { class: 'list' });
  ui.sessions = el('div', { class: 'list' });

  ui.swLabel = el('input', { type: 'text', placeholder: 'Cosa stai studiando? (es. brano, esercizio)', class: 'text' });
  ui.swTime = el('div', { class: 'big-time' }, '0:00');
  ui.swBtn = el('button', { class: 'btn big primary', onclick: toggleStopwatch }, '▶ Avvia cronometro');

  ui.goal = el('input', { type: 'number', min: 5, max: 600, value: data.goal, inputmode: 'numeric' });
  ui.goal.addEventListener('change', () => { data.goal = Math.max(5, Math.min(600, Number(ui.goal.value) || 30)); ui.goal.value = data.goal; save(); render(); });

  const mDate = el('input', { type: 'date', value: dayKey(), class: 'text' });
  const mMin = el('input', { type: 'number', min: 1, max: 600, value: 20, inputmode: 'numeric' });
  const mNote = el('input', { type: 'text', placeholder: 'Nota (facoltativa)', class: 'text' });
  const addManual = () => {
    const [y, m, d] = mDate.value.split('-').map(Number);
    if (!y) return;
    logSession({ module: 'manual', label: mNote.value.trim() || 'Pratica libera', seconds: Number(mMin.value) * 60, start: new Date(y, m - 1, d, 12).getTime(), note: mNote.value.trim() });
    mNote.value = '';
  };

  const importInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  importInput.addEventListener('change', async () => {
    const f = importInput.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.sessions)) throw new Error('formato');
      const ids = new Set(data.sessions.map((s) => s.id));
      d.sessions.forEach((s) => { if (!ids.has(s.id)) data.sessions.push(s); });
      data.sessions.sort((a, b) => a.start - b.start);
      if (d.goal) data.goal = d.goal;
      save(); render();
      alertMsg(`Importate ${d.sessions.length} sessioni.`);
    } catch (e) { alertMsg('File non valido.'); }
    importInput.value = '';
  });

  ui.msg = el('p', { class: 'hint' });

  root.append(
    el('div', { class: 'card' }, el('h3', {}, 'Oggi'), ui.today),
    el('div', { class: 'card' }, el('h3', {}, 'Cronometro di pratica'),
      el('p', { class: 'hint', style: 'margin:0 0 8px' }, 'Per quando studi senza usare l’app (brani, tecnica…). Metronomo, basi, linee, looper, orecchio e rallentatore vengono registrati da soli.'),
      ui.swLabel, ui.swTime, ui.swBtn),
    el('div', { class: 'card' }, el('h3', {}, 'Ultimi 7 giorni'), ui.chart, ui.chartNote, ui.totals),
    el('div', { class: 'card' }, el('h3', {}, 'Attività (ultimi 7 giorni)'), ui.byModule),
    el('div', { class: 'card' }, el('h3', {}, 'Record di velocità (BPM)'), ui.records),
    el('div', { class: 'card' }, el('h3', {}, 'Sessioni recenti'), ui.sessions,
      el('details', { class: 'add-manual' }, el('summary', {}, '+ Aggiungi una sessione a mano'),
        el('div', { class: 'grid2', style: 'margin-top:10px' },
          el('label', {}, 'Data', mDate), el('label', {}, 'Minuti', mMin)),
        el('div', { style: 'margin-top:10px' }, mNote),
        el('button', { class: 'btn', style: 'margin-top:10px', onclick: addManual }, 'Aggiungi'))),
    el('div', { class: 'card' }, el('h3', {}, 'Impostazioni e backup'),
      el('label', {}, 'Obiettivo giornaliero (minuti)', ui.goal),
      el('div', { class: 'row', style: 'margin-top:12px' },
        el('button', { class: 'btn', onclick: exportJson }, '⬇ Backup (JSON)'),
        el('button', { class: 'btn', onclick: () => importInput.click() }, '⬆ Ripristina backup'),
        el('button', { class: 'btn', onclick: exportCsv }, '⬇ Esporta CSV')),
      importInput, ui.msg,
      el('p', { class: 'hint' }, 'I dati restano solo su questo dispositivo. Fai un backup ogni tanto, soprattutto su iPhone.')),
  );
  onDiaryChange(render);
  if (sw) startSwTicker();
  render();
}

const alertMsg = (t) => { ui.msg.textContent = t; setTimeout(() => { ui.msg.textContent = ''; }, 5000); };

function render() {
  if (!ui.today) return;
  const today = minutesOn(dayKey());
  const pct = Math.min(100, (today / data.goal) * 100);
  const st = streak();
  ui.today.replaceChildren(
    el('div', { class: 'today-row' },
      el('div', {}, el('span', { class: 'today-min' }, String(Math.round(today))), el('span', { class: 'today-goal' }, ` / ${data.goal} min`)),
      el('div', { class: 'streak' }, st > 0 ? `🔥 ${st} ${st === 1 ? 'giorno' : 'giorni'} di fila` : 'Inizia la tua serie oggi')),
    el('div', { class: 'progress' + (pct >= 100 ? ' done' : '') }, el('div', { style: `width:${pct}%` })),
    el('p', { class: 'hint' }, pct >= 100 ? 'Obiettivo di oggi raggiunto ✓' : `Ti mancano ${Math.ceil(data.goal - today)} minuti all’obiettivo.`),
  );

  // grafico a barre: minuti al giorno, linea dell'obiettivo
  const days = lastDays(7);
  const max = Math.max(data.goal * 1.2, ...days.map((d) => d.min), 1);
  ui.chart.replaceChildren(
    el('div', { class: 'goal-line', style: `bottom:${(data.goal / max) * 100}%` }),
    ...days.map((d, i) => {
      const h = (d.min / max) * 100;
      const isToday = i === days.length - 1;
      const col = el('button', {
        class: 'col' + (isToday ? ' today' : ''), title: `${WD[d.date.getDay()]} ${d.date.getDate()}: ${fmtMin(d.min)}`,
        onclick: () => { ui.chartNote.textContent = `${WD[d.date.getDay()]} ${d.date.getDate()}/${d.date.getMonth() + 1}: ${fmtMin(d.min)}`; },
      },
      el('span', { class: 'val' }, d.min >= 1 ? String(Math.round(d.min)) : ''),
      el('span', { class: 'bar', style: `height:${Math.max(h, d.min > 0 ? 2 : 0)}%` }),
      el('span', { class: 'lab' }, isToday ? 'oggi' : WD[d.date.getDay()]));
      return col;
    }),
  );
  ui.chartNote.textContent = `Linea tratteggiata: obiettivo di ${data.goal} minuti. Tocca una colonna per i dettagli.`;

  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const week = days.reduce((a, d) => a + d.min, 0);
  const month = data.sessions.filter((s) => s.day.startsWith(monthPrefix)).reduce((a, s) => a + s.sec, 0) / 60;
  const all = data.sessions.reduce((a, s) => a + s.sec, 0) / 60;
  ui.totals.replaceChildren(
    stat('7 giorni', fmtMin(week)), stat('Questo mese', fmtMin(month)), stat('Totale', fmtMin(all)));

  // per attività
  const since = days[0].key;
  const byMod = {};
  data.sessions.filter((s) => s.day >= since).forEach((s) => { byMod[s.module] = (byMod[s.module] || 0) + s.sec / 60; });
  const modEntries = Object.entries(byMod).sort((a, b) => b[1] - a[1]);
  const modMax = Math.max(1, ...modEntries.map((e) => e[1]));
  ui.byModule.replaceChildren(...(modEntries.length ? modEntries.map(([m, min]) => el('div', { class: 'hbar-row' },
    el('span', { class: 'hbar-name' }, MODULE_NAMES[m] || m),
    el('span', { class: 'hbar' }, el('span', { style: `width:${(min / modMax) * 100}%` })),
    el('span', { class: 'hbar-val' }, fmtMin(min)))) : [el('p', { class: 'hint' }, 'Ancora nessuna attività questa settimana.')]));

  // record BPM per esercizio
  const rec = {};
  data.sessions.filter((s) => s.bpm).forEach((s) => {
    const r = rec[s.label];
    if (!r || s.bpm > r.bpm || (s.bpm === r.bpm && s.start > r.start)) rec[s.label] = { bpm: s.bpm, start: s.start };
  });
  const recEntries = Object.entries(rec).sort((a, b) => b[1].start - a[1].start).slice(0, 12);
  ui.records.replaceChildren(...(recEntries.length ? recEntries.map(([label, r]) => el('div', { class: 'list-row' },
    el('span', { class: 'grow' }, label),
    el('span', { class: 'muted' }, new Date(r.start).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })),
    el('b', {}, `${r.bpm} BPM`))) : [el('p', { class: 'hint' }, 'Suona con metronomo, basi o linee: qui compariranno i BPM più alti per ogni esercizio.')]));

  // sessioni recenti
  const recent = data.sessions.slice(-30).reverse();
  ui.sessions.replaceChildren(...(recent.length ? recent.map((s) => el('div', { class: 'list-row' },
    el('span', { class: 'muted small' }, new Date(s.start).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })),
    el('span', { class: 'grow' }, s.label, s.bpm ? el('span', { class: 'muted' }, ` · ${s.bpm} BPM`) : null),
    el('b', {}, fmtMin(s.sec / 60)),
    el('button', { class: 'icon-btn', 'aria-label': 'Elimina', onclick: () => { data.sessions = data.sessions.filter((x) => x.id !== s.id); save(); render(); } }, '✕'))) : [el('p', { class: 'hint' }, 'Nessuna sessione registrata.')]));
}

const stat = (label, value) => el('div', { class: 'stat' }, el('b', {}, value), el('span', {}, label));

// ---------- cronometro ----------
function startSwTicker() {
  ui.swBtn.textContent = '■ Ferma e salva';
  ui.swBtn.classList.remove('primary');
  ui.swLabel.value = sw.label || '';
  clearInterval(swTimer);
  const tick = () => {
    const s = (Date.now() - sw.start) / 1000;
    ui.swTime.textContent = `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${pad(Math.floor(s / 60) % 60)}:${pad(Math.floor(s % 60))}`;
  };
  tick();
  swTimer = setInterval(tick, 500);
}

function toggleStopwatch() {
  if (sw) {
    clearInterval(swTimer);
    logSession({ module: 'manual', label: ui.swLabel.value.trim() || 'Pratica libera', seconds: (Date.now() - sw.start) / 1000, start: sw.start });
    sw = null;
    localStorage.removeItem(SW_KEY);
    ui.swBtn.textContent = '▶ Avvia cronometro';
    ui.swBtn.classList.add('primary');
    ui.swTime.textContent = '0:00';
  } else {
    sw = { start: Date.now(), label: ui.swLabel.value.trim() };
    localStorage.setItem(SW_KEY, JSON.stringify(sw));
    startSwTicker();
  }
}

// ---------- esportazione ----------
function exportJson() {
  downloadBlob(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `guitarlab-diario-${dayKey()}.json`);
}
function exportCsv() {
  const rows = [['data', 'ora', 'attivita', 'esercizio', 'minuti', 'bpm', 'nota']];
  data.sessions.forEach((s) => {
    const d = new Date(s.start);
    rows.push([s.day, `${pad(d.getHours())}:${pad(d.getMinutes())}`, MODULE_NAMES[s.module] || s.module, s.label, (s.sec / 60).toFixed(1), s.bpm || '', s.note || '']);
  });
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv' }), `guitarlab-diario-${dayKey()}.csv`);
}

export default {
  id: 'diary',
  title: 'Diario di pratica',
  short: 'Diario',
  desc: 'Minuti di studio, obiettivo giornaliero, serie di giorni, record di BPM e cronometro.',
  icon: ICON,
  mount,
  show: render,
};
