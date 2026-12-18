// Looper (registrazioni a strati sincronizzate col tempo) + registrazione libera sopra la base + archivio registrazioni
import { settings } from './settings.js';
import { transport, ensureAudio, click, getMaster, getCtx, setAudioSession } from './audio.js';
import { STYLES as DRUM_STYLES, clonePattern, playDrumStep } from './drums.js';
import { el, options, bpmControl, keepAwake } from './util.js';
import { takes, encodeWav, normalize, shareOrDownload, fmtTime } from './db.js';

const ICON = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M17 7a7 7 0 1 0 2 5"/><path fill="currentColor" d="M15 3l5 1-2 5z"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';

// ---------- microfono + worklet ----------
let mic = null;
let workletLoaded = false;
let jobSeq = 0;
const pending = new Map();
let loopBus = null;

async function ensureMic() {
  const ctx = await ensureAudio();
  if (mic) return mic;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Microfono non disponibile: apri l’app in HTTPS (es. GitHub Pages).');
  }
  if (!ctx.audioWorklet) throw new Error('Questo browser non supporta la registrazione (AudioWorklet). Aggiorna il sistema o il browser.');
  setAudioSession('play-and-record');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  if (!workletLoaded) { await ctx.audioWorklet.addModule(new URL('./rec-worklet.js', import.meta.url).href); workletLoaded = true; }
  const node = new AudioWorkletNode(ctx, 'guitarlab-rec', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1] });
  const src = ctx.createMediaStreamSource(stream);
  src.connect(node, 0, 0);
  getMaster().connect(node, 0, 1);
  const sink = ctx.createGain(); sink.gain.value = 0;
  node.connect(sink).connect(ctx.destination);
  node.port.onmessage = (e) => {
    const cb = pending.get(e.data.id);
    pending.delete(e.data.id);
    if (cb) cb(e.data.data);
  };
  mic = { stream, src, node };
  return mic;
}

// Spegne il microfono quando non serve più (l'indicatore del microfono del telefono si spegne)
function releaseMic() {
  if (!mic || L.recJob || L.free || L.armed) return;
  mic.stream.getTracks().forEach((t) => t.stop());
  try { mic.src.disconnect(); getMaster().disconnect(mic.node); mic.node.disconnect(); } catch (e) { /* già scollegato */ }
  pending.clear();
  mic = null;
  setAudioSession('playback');
}

function recordJob(start, end, offsets, maxLen) {
  const id = ++jobSeq;
  const promise = new Promise((resolve) => pending.set(id, resolve));
  mic.node.port.postMessage({ cmd: 'record', id, start, end, offsets, maxLen });
  return { id, promise };
}

function latencySec() {
  const v = settings.get('recLatencyMs');
  return v != null ? v / 1000 : estimateLatency();
}
function estimateLatency() {
  const ctx = getCtx();
  const out = ctx ? (ctx.outputLatency || ctx.baseLatency || 0.02) : 0.03;
  let inp = 0.012;
  try { inp = (mic && mic.stream.getAudioTracks()[0].getSettings().latency) || inp; } catch (e) { /* ignora */ }
  return out + inp;
}

// ---------- stato ----------
const L = {
  bars: 2, backing: 'click', countIn: true,
  layers: [], status: 'idle', armed: false, recJob: null,
  lastLoopStart: 0, free: null, pattern: null,
};
let bpm = 90;
let ui = {};
let layerSeq = 0;

const loopSec = () => L.bars * 4 * 60 / bpm;

function mount(root) {
  ui.bpm = bpmControl({ value: bpm, min: 40, max: 240, onChange: (v) => { bpm = v; if (isMine()) transport.bpm = v; } });
  ui.bars = el('select', { 'aria-label': 'Lunghezza del loop' });
  options(ui.bars, [[1, '1 battuta'], [2, '2 battute'], [4, '4 battute'], [8, '8 battute']], L.bars);
  ui.bars.addEventListener('change', () => { L.bars = Number(ui.bars.value); });
  ui.backing = el('select', { 'aria-label': 'Accompagnamento' });
  options(ui.backing, [['none', 'Nessuno'], ['click', 'Click del metronomo'],
    ...Object.entries(DRUM_STYLES).map(([k, s]) => [k, 'Batteria: ' + s.label])], L.backing);
  ui.backing.addEventListener('change', () => { L.backing = ui.backing.value; L.pattern = DRUM_STYLES[L.backing] ? clonePattern(L.backing) : null; if (isMine()) transport.swing = swingFor(); });
  const ci = el('input', { type: 'checkbox', checked: L.countIn });
  ci.addEventListener('change', () => { L.countIn = ci.checked; });

  ui.status = el('div', { class: 'loop-status' }, 'Pronto');
  ui.progress = el('div', { class: 'progress' }, el('div'));
  ui.beat = el('div', { class: 'hint', style: 'text-align:center' }, '');
  ui.recBtn = el('button', { class: 'btn big rec', onclick: onRecord }, '● Registra loop');
  ui.playBtn = el('button', { class: 'btn', onclick: onPlay }, '▶ Play');
  ui.undoBtn = el('button', { class: 'btn', onclick: undo }, '↶ Annulla');
  ui.clearBtn = el('button', { class: 'btn', onclick: clearAll }, '🗑 Cancella');
  ui.saveLoopBtn = el('button', { class: 'btn', onclick: saveLoop }, '💾 Salva loop');
  ui.layers = el('div', { class: 'list' });
  ui.err = el('div', { class: 'banner', hidden: true });

  ui.freeBtn = el('button', { class: 'btn big rec', onclick: onFree }, '● Registra');
  ui.freeTime = el('div', { class: 'big-time' }, '0:00');
  ui.freeBacking = el('input', { type: 'checkbox', checked: true });

  ui.takes = el('div', { class: 'list' });
  ui.player = el('audio', { controls: true, preload: 'none', style: 'width:100%;margin-top:10px', hidden: true });
  ui.playerLabel = el('p', { class: 'hint' });

  ui.lat = el('input', { type: 'range', min: 0, max: 400, step: 1 });
  ui.latVal = el('b', {});
  ui.lat.addEventListener('input', () => { settings.set('recLatencyMs', Number(ui.lat.value)); ui.latVal.textContent = ui.lat.value + ' ms'; });
  ui.calMsg = el('p', { class: 'hint' });

  root.append(
    ui.err,
    el('div', { class: 'card' }, el('h3', {}, 'Tempo e accompagnamento'), ui.bpm.root,
      el('div', { class: 'grid2', style: 'margin-top:12px' },
        el('label', {}, 'Lunghezza loop', ui.bars),
        el('label', {}, 'Accompagnamento', ui.backing)),
      el('label', { class: 'inline', style: 'margin-top:10px' }, ci, 'Conteggio di 1 battuta prima di registrare')),
    el('div', { class: 'card' }, el('h3', {}, 'Looper'),
      ui.status, ui.progress, ui.beat,
      el('div', { style: 'margin-top:12px' }, ui.recBtn),
      el('div', { class: 'row', style: 'margin-top:10px' }, ui.playBtn, ui.undoBtn, ui.clearBtn, ui.saveLoopBtn),
      el('div', { style: 'margin-top:12px' }, ui.layers),
      el('p', { class: 'hint' }, 'Registra un giro, poi aggiungi altri strati con “Sovraincidi” (es. gli accordi, poi un riff, poi percussioni sulla cassa della chitarra). Il loop resta a tempo con l’accompagnamento.')),
    el('div', { class: 'card' }, el('h3', {}, 'Registrazione libera'),
      el('p', { class: 'hint', style: 'margin:0 0 8px' }, 'Registra quanto vuoi suonando sopra l’accompagnamento scelto (e sul loop, se c’è). Poi riascoltati qui sotto.'),
      el('label', { class: 'inline' }, ui.freeBacking, 'Includi la base nella registrazione'),
      ui.freeTime, ui.freeBtn),
    el('div', { class: 'card' }, el('h3', {}, 'Le mie registrazioni'), ui.takes, ui.playerLabel, ui.player),
    el('div', { class: 'card' }, el('h3', {}, 'Compensazione latenza'),
      el('label', {}, el('span', {}, 'Ritardo del microfono: ', ui.latVal), ui.lat),
      el('div', { class: 'row', style: 'margin-top:10px' },
        el('button', { class: 'btn', onclick: calibrate }, '🎯 Calibra col microfono'),
        el('button', { class: 'btn', onclick: () => { settings.set('recLatencyMs', null); syncLatency(); } }, 'Stima automatica')),
      ui.calMsg,
      el('p', { class: 'hint' }, 'Se le registrazioni suonano “in ritardo” rispetto al click, aumenta il valore. La calibrazione emette alcuni bip dall’altoparlante e li riascolta: falla senza cuffie, in silenzio.')),
  );
  syncLatency();
  renderLayers();
  renderTakes();
  updateButtons();
}

function syncLatency() {
  const v = settings.get('recLatencyMs');
  const ms = Math.round((v != null ? v / 1000 : estimateLatency()) * 1000);
  ui.lat.value = ms;
  ui.latVal.textContent = ms + ' ms' + (v == null ? ' (stima)' : '');
}

const swingFor = () => (DRUM_STYLES[L.backing] ? DRUM_STYLES[L.backing].swing : 0);
const isMine = () => transport.owner === 'looper';
const showErr = (t) => { ui.err.textContent = t; ui.err.hidden = !t; };

function setStatus(text, cls = '') {
  ui.status.textContent = text;
  ui.status.className = 'loop-status ' + cls;
}

function updateButtons() {
  const has = L.layers.length > 0;
  ui.recBtn.textContent = L.armed || L.recJob ? (L.recJob ? '● Registrazione…' : '● In attesa del giro…') : has ? '⊕ Sovraincidi' : '● Registra loop';
  ui.recBtn.disabled = !!(L.armed || L.recJob) || !!L.free;
  ui.playBtn.textContent = isMine() ? '■ Stop' : '▶ Play';
  ui.playBtn.disabled = !has && !isMine();
  ui.undoBtn.disabled = !has;
  ui.clearBtn.disabled = !has && !isMine();
  ui.saveLoopBtn.disabled = !has;
  ui.freeBtn.textContent = L.free ? '■ Ferma e salva' : '● Registra';
  // il tempo e la lunghezza non si cambiano con un loop già registrato
  ui.bpm.root.querySelectorAll('input,button').forEach((x) => { x.disabled = has; });
  ui.bars.disabled = has;
}

// ---------- transport ----------
async function startTransport(withCountIn) {
  await ensureAudio();
  const ctx = getCtx();
  if (!loopBus) { loopBus = ctx.createGain(); loopBus.connect(getMaster()); }
  if (!L.pattern && DRUM_STYLES[L.backing]) L.pattern = clonePattern(L.backing);
  transport.bpm = bpm;
  const count = withCountIn ? 16 : 0;
  const bars = L.bars;
  await transport.start('looper', {
    spb: 4,
    swing: swingFor(),
    label: () => `Looper ${bars} batt.`,
    onStep: (step, t) => {
      const s = step - count;
      if (s < 0) {
        if (step % 4 === 0) {
          const beat = step / 4;
          click(t, beat === 0 ? 2 : 1, 'wood');
          transport.visual(t, () => setStatus(`Conteggio… ${beat + 1}`, 'count'));
        }
        return;
      }
      const st = s % 16;
      const bar = Math.floor(s / 16);
      if (L.backing === 'click') { if (st % 4 === 0) click(t, st === 0 ? 2 : 1); }
      else if (L.pattern) playDrumStep(L.pattern, st, t, false);

      if (st === 0 && bar % bars === 0) onLoopStart(t, s === 0);
      const frac = ((bar % bars) * 16 + st) / (bars * 16);
      transport.visual(t, () => {
        ui.progress.firstChild.style.width = (frac * 100) + '%';
        if (st % 4 === 0) ui.beat.textContent = `Battuta ${(bar % bars) + 1}/${bars} · battito ${st / 4 + 1}`;
      });
    },
    onStop: () => {
      stopAllSources();
      if (L.recJob) { mic.node.port.postMessage({ cmd: 'cancel', id: L.recJob.id }); pending.delete(L.recJob.id); L.recJob = null; }
      L.armed = false;
      if (L.free) finishFree(true);
      ui.progress.firstChild.style.width = '0';
      ui.beat.textContent = '';
      setStatus(L.layers.length ? `Loop pronto · ${L.layers.length} ${L.layers.length === 1 ? 'strato' : 'strati'}` : 'Pronto');
      keepAwake(false);
      updateButtons();
    },
  });
  keepAwake(true);
  updateButtons();
}

function onLoopStart(t, first) {
  L.lastLoopStart = t;
  L.layers.forEach((layer) => playLayer(layer, t, 0));
  if (L.armed && !L.recJob) {
    L.armed = false;
    const sr = getCtx().sampleRate;
    const start = Math.round((t + latencySec()) * sr);
    const frames = Math.round(loopSec() * sr);
    const job = recordJob(start, start + frames, [0]);
    L.recJob = job;
    transport.visual(t, () => { setStatus(`● Registro lo strato ${L.layers.length + 1}`, 'rec'); updateButtons(); });
    job.promise.then(([data]) => {
      if (L.recJob !== job) return;
      L.recJob = null;
      addLayer(data);
    });
  } else if (!L.recJob && !L.free) {
    transport.visual(t, () => setStatus(L.layers.length ? `▶ In loop · ${L.layers.length} ${L.layers.length === 1 ? 'strato' : 'strati'}` : '▶ In riproduzione', 'play'));
  }
  if (first && L.free && !L.free.job) beginFreeJob(t);
}

function playLayer(layer, when, offset) {
  const ctx = getCtx();
  const src = ctx.createBufferSource();
  src.buffer = layer.buffer;
  src.connect(layer.gain);
  src.start(when, offset);
  layer.sources.push(src);
  src.onended = () => { layer.sources = layer.sources.filter((x) => x !== src); };
}

function stopAllSources() {
  L.layers.forEach((l) => { l.sources.forEach((s) => { try { s.stop(); } catch (e) { /* già fermo */ } }); l.sources = []; });
}

function addLayer(data) {
  const ctx = getCtx();
  const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
  buffer.getChannelData(0).set(data);
  const gain = ctx.createGain();
  gain.connect(loopBus);
  const layer = { id: ++layerSeq, buffer, gain, vol: 1, muted: false, sources: [] };
  L.layers.push(layer);
  // entra subito nel giro in corso, a tempo
  if (isMine()) {
    const now = ctx.currentTime;
    const len = buffer.duration;
    if (L.lastLoopStart > now) playLayer(layer, L.lastLoopStart, 0);
    let ls = L.lastLoopStart;
    while (ls > now) ls -= len;
    const off = now + 0.03 - ls;
    if (off >= 0 && off < len - 0.05) playLayer(layer, now + 0.03, off);
  }
  setStatus(`▶ In loop · ${L.layers.length} ${L.layers.length === 1 ? 'strato' : 'strati'}`, 'play');
  renderLayers();
  updateButtons();
}

// ---------- azioni ----------
async function onRecord() {
  showErr('');
  try { await ensureMic(); } catch (e) { showErr(micError(e)); return; }
  syncLatency();
  L.armed = true;
  if (!isMine()) await startTransport(L.countIn || L.layers.length > 0);
  setStatus(L.layers.length ? 'Sovraincisione al prossimo giro…' : 'Pronto a registrare…', 'count');
  updateButtons();
}

async function onPlay() {
  if (isMine()) { transport.stop(); return; }
  await startTransport(false);
}

function undo() {
  const layer = L.layers.pop();
  if (!layer) return;
  layer.sources.forEach((s) => { try { s.stop(); } catch (e) { /* */ } });
  layer.gain.disconnect();
  renderLayers(); updateButtons();
  if (!L.layers.length && isMine() && !L.free) transport.stop();
}

function clearAll() {
  if (L.layers.length && !confirm('Cancellare tutti gli strati del loop?')) return;
  if (isMine()) transport.stop();
  stopAllSources();
  L.layers.forEach((l) => l.gain.disconnect());
  L.layers = [];
  setStatus('Pronto');
  renderLayers(); updateButtons();
}

function renderLayers() {
  ui.layers.replaceChildren(...L.layers.map((l, i) => {
    const vol = el('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: l.vol, 'aria-label': 'Volume strato' });
    vol.addEventListener('input', () => { l.vol = Number(vol.value); if (!l.muted) l.gain.gain.value = l.vol; });
    const mute = el('button', { class: 'chip' + (l.muted ? '' : ' on'), onclick: () => {
      l.muted = !l.muted; l.gain.gain.value = l.muted ? 0 : l.vol; mute.classList.toggle('on', !l.muted);
    } }, `Strato ${i + 1}`);
    return el('div', { class: 'list-row' }, mute, vol);
  }));
}

function mixLoop(repeats = 4) {
  const ctx = getCtx();
  const n = L.layers[0].buffer.length;
  const out = new Float32Array(n * repeats);
  for (const l of L.layers) {
    if (l.muted) continue;
    const d = l.buffer.getChannelData(0);
    for (let r = 0; r < repeats; r++) for (let i = 0; i < Math.min(n, d.length); i++) out[r * n + i] += d[i] * l.vol;
  }
  return { samples: normalize(out), sr: ctx.sampleRate };
}

async function saveLoop() {
  if (!L.layers.length) return;
  const { samples, sr } = mixLoop(4);
  await saveTake(samples, sr, `Loop ${L.bars} batt. · ${bpm} BPM`);
}

// ---------- registrazione libera ----------
async function onFree() {
  showErr('');
  if (L.free) { stopFree(); return; }
  try { await ensureMic(); } catch (e) { showErr(micError(e)); return; }
  syncLatency();
  L.free = { job: null, includeBacking: ui.freeBacking.checked, startTime: 0, timer: 0 };
  updateButtons();
  if (isMine()) {
    // il transport sta già suonando: comincio subito
    beginFreeJob(getCtx().currentTime + 0.05);
  } else {
    await startTransport(L.countIn);
  }
}

function beginFreeJob(t) {
  const sr = getCtx().sampleRate;
  const lat = Math.round(latencySec() * sr);
  L.free.job = recordJob(Math.round(t * sr), Infinity, [lat, 0], sr * 600);
  L.free.startTime = t;
  transport.visual(t, () => setStatus('● Registrazione libera', 'rec'));
  clearInterval(L.free.timer);
  L.free.timer = setInterval(() => {
    const s = getCtx().currentTime - L.free.startTime;
    ui.freeTime.textContent = fmtTime(s);
    if (s > 600) stopFree(); // limite 10 minuti
  }, 250);
}

function stopFree() {
  if (!L.free) return;
  if (L.free.job) {
    const end = Math.round(getCtx().currentTime * getCtx().sampleRate);
    mic.node.port.postMessage({ cmd: 'stop', id: L.free.job.id, end });
  }
  finishFree(false);
  if (isMine() && !L.layers.length) transport.stop();
  else if (isMine() && !L.recJob) setStatus(`▶ In loop · ${L.layers.length} strati`, 'play');
}

function finishFree(fromStop) {
  const f = L.free;
  if (!f) return;
  L.free = null;
  clearInterval(f.timer);
  ui.freeTime.textContent = '0:00';
  updateButtons();
  if (!f.job) return;
  if (fromStop) {
    const end = Math.round(getCtx().currentTime * getCtx().sampleRate);
    mic.node.port.postMessage({ cmd: 'stop', id: f.job.id, end });
  }
  f.job.promise.then(async ([voice, backing]) => {
    const out = new Float32Array(voice.length);
    for (let i = 0; i < out.length; i++) out[i] = voice[i] + (f.includeBacking && backing ? backing[i] * 0.6 : 0);
    if (out.length < getCtx().sampleRate) return; // meno di un secondo: scarto
    const d = new Date();
    await saveTake(normalize(out), getCtx().sampleRate, `Registrazione ${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`);
  });
}

// ---------- archivio ----------
async function saveTake(samples, sr, name) {
  const wav = encodeWav(samples, sr);
  const id = Date.now().toString(36);
  try {
    await takes.put({ id, name, date: Date.now(), duration: samples.length / sr, wav });
  } catch (e) {
    showErr('Impossibile salvare la registrazione (spazio esaurito?). Te la faccio scaricare.');
    shareOrDownload(new Blob([wav], { type: 'audio/wav' }), name + '.wav');
  }
  renderTakes();
}

let currentUrl = null;
async function renderTakes() {
  let list = [];
  try { list = await takes.list(); } catch (e) { /* IndexedDB non disponibile */ }
  ui.takes.replaceChildren(...(list.length ? list.map((t) => el('div', { class: 'list-row' },
    el('button', { class: 'icon-btn play-take', 'aria-label': 'Ascolta', onclick: () => playTake(t) }, '▶'),
    el('span', { class: 'grow' }, t.name, el('span', { class: 'muted' }, ` · ${fmtTime(t.duration)}`)),
    el('button', { class: 'icon-btn', 'aria-label': 'Scarica o condividi', onclick: async () => {
      const full = await takes.get(t.id);
      shareOrDownload(new Blob([full.wav], { type: 'audio/wav' }), safeName(t.name) + '.wav');
    } }, '⬇'),
    el('button', { class: 'icon-btn', 'aria-label': 'Rinomina', onclick: async () => {
      const n = prompt('Nuovo nome', t.name);
      if (!n) return;
      const full = await takes.get(t.id); full.name = n.trim() || t.name; await takes.put(full); renderTakes();
    } }, '✎'),
    el('button', { class: 'icon-btn', 'aria-label': 'Elimina', onclick: async () => {
      if (!confirm(`Eliminare “${t.name}”?`)) return;
      await takes.remove(t.id); renderTakes();
    } }, '✕'))) : [el('p', { class: 'hint' }, 'Ancora nessuna registrazione.')]));
}

const safeName = (s) => s.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'registrazione';

async function playTake(t) {
  const full = await takes.get(t.id);
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(new Blob([full.wav], { type: 'audio/wav' }));
  ui.player.src = currentUrl;
  ui.player.hidden = false;
  ui.playerLabel.textContent = 'In ascolto: ' + t.name;
  ui.player.play().catch(() => {});
}

function micError(e) {
  if (e && e.name === 'NotAllowedError') return 'Permesso del microfono negato: abilitalo nelle impostazioni del browser per questo sito.';
  return 'Impossibile usare il microfono: ' + (e && e.message ? e.message : e);
}

// ---------- calibrazione della latenza ----------
async function calibrate() {
  showErr('');
  if (isMine() || transport.running) transport.stop();
  try { await ensureMic(); } catch (e) { showErr(micError(e)); return; }
  const ctx = getCtx();
  const sr = ctx.sampleRate;
  const t0 = ctx.currentTime + 0.4;
  const gap = 0.6, n = 5;
  ui.calMsg.textContent = 'Ascolto…';
  for (let k = 0; k < n; k++) {
    const t = t0 + k * gap;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g).connect(getMaster()); o.start(t); o.stop(t + 0.05);
  }
  const start = Math.round((t0 - 0.1) * sr);
  const job = recordJob(start, start + Math.round((n * gap + 0.2) * sr), [0]);
  const [data] = await job.promise;
  // per ogni bip: primo campione che supera una soglia relativa al picco della finestra
  const delays = [];
  for (let k = 0; k < n; k++) {
    const a = Math.round((0.1 + k * gap) * sr);
    const b = Math.min(data.length, a + Math.round(0.5 * sr));
    const noiseEnd = a;
    let noise = 0;
    for (let i = Math.max(0, noiseEnd - Math.round(0.05 * sr)); i < noiseEnd; i++) noise = Math.max(noise, Math.abs(data[i]));
    let peak = 0;
    for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(data[i]));
    if (peak < Math.max(0.01, noise * 4)) continue;
    const thr = Math.max(noise * 3, peak * 0.3);
    for (let i = a; i < b; i++) if (Math.abs(data[i]) > thr) { delays.push((i - a) / sr); break; }
  }
  if (delays.length < 3) {
    ui.calMsg.textContent = 'Non ho sentito i bip: togli le cuffie, alza il volume e riprova in un posto silenzioso. In alternativa regola a mano.';
    return;
  }
  delays.sort((x, y) => x - y);
  const med = delays[delays.length >> 1];
  const spread = delays[delays.length - 1] - delays[0];
  const ms = Math.round(med * 1000);
  settings.set('recLatencyMs', ms);
  syncLatency();
  ui.calMsg.textContent = `Latenza misurata: ${ms} ms` + (spread > 0.02 ? ' (misure un po’ variabili: ripeti per conferma)' : ' ✓');
}

export default {
  id: 'looper',
  title: 'Looper e registratore',
  short: 'Looper',
  desc: 'Registra loop a strati a tempo, suona sopra la base e riascoltati.',
  icon: ICON,
  mount,
  show() { syncLatency(); renderTakes(); updateButtons(); },
  // uscendo dalla sezione il microfono si spegne, a meno che non si stia registrando
  hide() { releaseMic(); },
};
