// Rallentatore: carica un brano, rallentalo senza cambiare l'intonazione, cambia tonalità, loop A-B, filtri per la chitarra
import { ensureAudio, getMaster, getCtx, setAudioSession } from './audio.js';
import { el, options, keepAwake } from './util.js';
import { fmtTime } from './db.js';
import { logSession } from './diary.js';

const ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 13V9M9 2h6"/><path fill="currentColor" d="M5 13h3l-1.5 2.5z"/></svg>';

let ui = {};
const S = {
  name: '', orig: null, proc: null, peaks: null,
  speed: 1, semis: 0, k: 1,
  a: 0, b: 0, loop: false,
  playing: false, src: null, startCtx: 0, startOrig: 0, pos: 0,
  filter: 'none', vol: 1, processing: false, jobId: 0,
  playStarted: 0, playedSec: 0,
};
let worker = null;
let chainIn = null, chainOut = null, filterNodes = [];

const rate = () => Math.pow(2, S.semis / 12);

function mount(root) {
  ui.file = el('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac', hidden: true });
  ui.file.addEventListener('change', () => { if (ui.file.files[0]) loadFile(ui.file.files[0]); ui.file.value = ''; });
  ui.openBtn = el('button', { class: 'btn big primary', onclick: () => ui.file.click() }, '📂 Apri un brano');
  ui.name = el('p', { class: 'hint' }, 'Formati: mp3, m4a/aac, wav… (i brani protetti di Apple Music/Spotify non si possono aprire).');
  ui.err = el('div', { class: 'banner', hidden: true });

  ui.canvas = el('canvas', { class: 'wave', height: 110 });
  ui.canvas.addEventListener('pointerdown', onWaveTap);
  ui.time = el('div', { class: 'wave-time' }, '0:00 / 0:00');
  ui.busy = el('div', { class: 'busy', hidden: true }, el('span', {}, 'Elaboro…'), el('div', { class: 'progress' }, el('div')));

  ui.playBtn = el('button', { class: 'btn round big-play', onclick: togglePlay, 'aria-label': 'Play/Pausa' }, '▶');
  const back = el('button', { class: 'btn', onclick: () => seek(S.loop ? S.a : 0) }, '⏮');
  const m5 = el('button', { class: 'btn', onclick: () => seek(curPos() - 5) }, '−5 s');
  const p5 = el('button', { class: 'btn', onclick: () => seek(curPos() + 5) }, '+5 s');

  ui.speed = el('input', { type: 'range', min: 25, max: 150, step: 5, value: 100 });
  ui.speedVal = el('b', {}, '100%');
  ui.speed.addEventListener('input', () => { ui.speedVal.textContent = ui.speed.value + '%'; });
  ui.speed.addEventListener('change', () => setSpeed(Number(ui.speed.value) / 100));
  ui.speedChips = el('div', { class: 'chips' }, [50, 60, 70, 75, 80, 90, 100].map((v) =>
    el('button', { class: 'chip' + (v === 100 ? ' on' : ''), 'data-v': v, onclick: () => setSpeed(v / 100) }, v + '%')));

  ui.pitch = el('select', { 'aria-label': 'Tonalità' });
  options(ui.pitch, Array.from({ length: 25 }, (_, i) => {
    const v = i - 12;
    const lab = v === 0 ? 'Originale' : `${v > 0 ? '+' : ''}${v} semiton${Math.abs(v) === 1 ? 'o' : 'i'}` + (v === -1 ? ' (½ tono sotto)' : v === 1 ? ' (½ tono sopra)' : v === -2 ? ' (1 tono sotto)' : '');
    return [v, lab];
  }), 0);
  ui.pitch.addEventListener('change', () => setPitch(Number(ui.pitch.value)));

  ui.filter = el('select', { 'aria-label': 'Filtro' });
  options(ui.filter, [['none', 'Normale'], ['boost', 'Esalta la chitarra'], ['mids', 'Solo frequenze medie (per capire la parte)'], ['sides', 'Togli il centro (voce, basso e cassa)'], ['nomids', 'Abbassa i medi (per suonarci sopra)']], 'none');
  ui.filter.addEventListener('change', () => { S.filter = ui.filter.value; buildFilter(); });
  ui.vol = el('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: 1 });
  ui.vol.addEventListener('input', () => { S.vol = Number(ui.vol.value); if (chainOut) chainOut.gain.value = S.vol; });

  ui.aBtn = el('button', { class: 'btn', onclick: () => setA(curPos()) }, 'A');
  ui.bBtn = el('button', { class: 'btn', onclick: () => setB(curPos()) }, 'B');
  ui.loopBtn = el('button', { class: 'btn', onclick: toggleLoop }, '🔁 Loop A–B');
  ui.clearAB = el('button', { class: 'btn', onclick: clearAB }, 'Cancella');
  ui.abInfo = el('p', { class: 'hint' }, 'Durante l’ascolto premi A all’inizio del passaggio e B alla fine, poi attiva il loop.');
  ui.nudges = el('div', { class: 'row' },
    el('button', { class: 'btn', onclick: () => setA(S.a - 0.1) }, 'A −0,1 s'),
    el('button', { class: 'btn', onclick: () => setA(S.a + 0.1) }, 'A +0,1 s'),
    el('button', { class: 'btn', onclick: () => setB(S.b - 0.1) }, 'B −0,1 s'),
    el('button', { class: 'btn', onclick: () => setB(S.b + 0.1) }, 'B +0,1 s'));

  ui.player = el('div', { hidden: true },
    el('div', { class: 'card' }, ui.canvas, ui.time, ui.busy,
      el('div', { class: 'transport-row' }, back, m5, ui.playBtn, p5)),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Velocità (senza cambiare l’intonazione)'),
      el('label', {}, el('span', {}, 'Velocità: ', ui.speedVal), ui.speed), ui.speedChips,
      el('label', { style: 'margin-top:12px' }, 'Tonalità', ui.pitch)),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Loop di un passaggio'),
      el('div', { class: 'row' }, ui.aBtn, ui.bBtn, ui.loopBtn, ui.clearAB), ui.nudges, ui.abInfo),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Ascolto'),
      el('label', {}, 'Filtro', ui.filter),
      el('label', { style: 'margin-top:10px' }, 'Volume', ui.vol)),
  );

  root.append(ui.err, el('div', { class: 'card' }, ui.openBtn, ui.name, ui.file), ui.player);
  window.addEventListener('resize', draw);
  requestAnimationFrame(function loop() { if (S.playing) { draw(); updateTime(); } requestAnimationFrame(loop); });
}

const showErr = (t) => { ui.err.textContent = t; ui.err.hidden = !t; };

// ---------- caricamento ----------
async function loadFile(file) {
  showErr('');
  stop();
  flushPractice();
  const ctx = await ensureAudio();
  ui.name.textContent = 'Carico “' + file.name + '”…';
  try {
    const data = await file.arrayBuffer();
    const buf = await new Promise((res, rej) => {
      const p = ctx.decodeAudioData(data, res, rej);
      if (p && p.then) p.then(res, rej);
    });
    S.orig = buf; S.proc = buf; S.name = file.name.replace(/\.[^.]+$/, '');
    S.pos = 0; S.a = 0; S.b = buf.duration; S.loop = false;
    computePeaks();
    ui.player.hidden = false;
    ui.name.textContent = `${S.name} · ${fmtTime(buf.duration)}`;
    if (buf.duration > 12 * 60) showErr('Brano molto lungo: l’elaborazione della velocità potrebbe richiedere memoria e tempo. Su telefono conviene usare brani sotto i 10 minuti.');
    updateAB(); draw(); updateTime();
    if (S.speed !== 1 || S.semis !== 0) await reprocess();
  } catch (e) {
    ui.name.textContent = '';
    showErr('Non riesco a leggere questo file audio. Prova un mp3, m4a o wav non protetto.');
  }
}

function computePeaks() {
  const n = 1200;
  const chs = Array.from({ length: S.orig.numberOfChannels }, (_, c) => S.orig.getChannelData(c));
  const len = chs[0].length;
  const step = Math.max(1, Math.floor(len / n));
  const peaks = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    const from = i * step, to = Math.min(len, from + step);
    for (let j = from; j < to; j += 4) for (const c of chs) { const v = Math.abs(c[j]); if (v > m) m = v; }
    peaks[i] = m;
  }
  const max = Math.max(...peaks, 0.01);
  S.peaks = peaks.map((p) => p / max);
}

// ---------- elaborazione velocità/tonalità ----------
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./stretch-worker.js', import.meta.url).href);
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== S.jobId) return;
      if (m.progress != null) ui.busy.querySelector('.progress div').style.width = (m.progress * 100) + '%';
      if (m.done) finishProcess(m.channels);
    };
  }
  return worker;
}

let resumeAfter = false;
async function reprocess() {
  if (!S.orig) return;
  const r = rate();
  const k = r / S.speed;
  const pos = curPos();
  resumeAfter = S.playing || resumeAfter;
  if (S.playing) pause();
  S.pos = pos;
  S.k = k;
  S.jobId++;
  if (Math.abs(k - 1) < 1e-6) { S.proc = S.orig; S.processing = false; ui.busy.hidden = true; afterProcess(); return; }
  S.processing = true;
  ui.busy.hidden = false;
  ui.busy.querySelector('.progress div').style.width = '0';
  const chs = Array.from({ length: S.orig.numberOfChannels }, (_, c) => S.orig.getChannelData(c).slice());
  getWorker().postMessage({ id: S.jobId, channels: chs, sr: S.orig.sampleRate, k }, chs.map((c) => c.buffer));
}

function finishProcess(channels) {
  const ctx = getCtx();
  const buf = ctx.createBuffer(channels.length, channels[0].length, S.orig.sampleRate);
  channels.forEach((c, i) => buf.copyToChannel(c, i));
  S.proc = buf;
  S.processing = false;
  ui.busy.hidden = true;
  afterProcess();
}

function afterProcess() {
  if (resumeAfter) { resumeAfter = false; play(); }
}

function setSpeed(v) {
  S.speed = v;
  ui.speed.value = Math.round(v * 100);
  ui.speedVal.textContent = Math.round(v * 100) + '%';
  ui.speedChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', Number(c.dataset.v) === Math.round(v * 100)));
  flushPractice();
  reprocess();
}
function setPitch(v) { S.semis = v; flushPractice(); reprocess(); }

// ---------- riproduzione ----------
function ensureChain() {
  const ctx = getCtx();
  if (chainIn) return;
  chainIn = ctx.createGain();
  chainOut = ctx.createGain();
  chainOut.gain.value = S.vol;
  chainOut.connect(getMaster());
  buildFilter();
}

function buildFilter() {
  if (!chainIn) return;
  const ctx = getCtx();
  chainIn.disconnect();
  filterNodes.forEach((n) => n.disconnect());
  const mk = (type, f, q, gain) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; if (gain != null) b.gain.value = gain; return b; };
  if (S.filter === 'sides') {
    // differenza tra i canali: sparisce quello che è al centro del mix (di solito voce, basso e cassa)
    const split = ctx.createChannelSplitter(2), inv = ctx.createGain(), sum = ctx.createGain(), lift = ctx.createGain();
    inv.gain.value = -1; lift.gain.value = 1.4;
    chainIn.connect(split); split.connect(sum, 0); split.connect(inv, 1); inv.connect(sum);
    sum.connect(lift).connect(chainOut);
    filterNodes = [split, inv, sum, lift];
    return;
  }
  filterNodes = {
    none: [],
    boost: [mk('lowshelf', 180, null, -6), mk('peaking', 1600, 0.8, 6), mk('highshelf', 7000, null, -3)],
    mids: [mk('highpass', 250, 0.7), mk('highpass', 250, 0.7), mk('lowpass', 4000, 0.7)],
    nomids: [mk('peaking', 900, 0.6, -14), mk('peaking', 2200, 0.9, -8)],
  }[S.filter];
  let node = chainIn;
  filterNodes.forEach((f) => { node.connect(f); node = f; });
  node.connect(chainOut);
}

function curPos() {
  if (!S.playing) return S.pos;
  const ctx = getCtx();
  const r = rate();
  let bufPos = S.startOrig * S.k + (ctx.currentTime - S.startCtx) * r;
  if (S.loop && S.src && S.src.loop) {
    const ls = S.a * S.k, le = S.b * S.k;
    if (bufPos > le && le > ls) bufPos = ls + ((bufPos - ls) % (le - ls));
  }
  return Math.min(bufPos / S.k, S.orig.duration);
}

async function play() {
  if (!S.orig || S.processing) { if (S.processing) resumeAfter = true; return; }
  const ctx = await ensureAudio();
  setAudioSession('playback');
  ensureChain();
  if (S.pos >= S.orig.duration - 0.05) S.pos = 0;
  if (S.loop && (S.pos < S.a || S.pos >= S.b)) S.pos = S.a;
  const src = ctx.createBufferSource();
  src.buffer = S.proc;
  src.playbackRate.value = rate();
  if (S.loop && S.b - S.a > 0.05) {
    src.loop = true;
    src.loopStart = S.a * S.k;
    src.loopEnd = S.b * S.k;
  }
  src.connect(chainIn);
  const when = ctx.currentTime + 0.03;
  src.start(when, S.pos * S.k);
  src.onended = () => {
    if (S.src !== src) return;
    S.playing = false; S.src = null; S.pos = 0;
    ui.playBtn.textContent = '▶';
    endPractice();
    draw(); updateTime();
  };
  S.src = src; S.startCtx = when; S.startOrig = S.pos; S.playing = true;
  ui.playBtn.textContent = '❚❚';
  S.playStarted = Date.now();
  keepAwake(true);
}

function pause() {
  if (!S.playing) return;
  S.pos = curPos();
  const src = S.src;
  S.src = null; S.playing = false;
  try { src.stop(); } catch (e) { /* */ }
  ui.playBtn.textContent = '▶';
  endPractice();
  draw(); updateTime();
}

function stop() { pause(); S.pos = 0; }
const togglePlay = () => (S.playing ? pause() : play());

function seek(t) {
  if (!S.orig) return;
  const was = S.playing;
  if (was) pause();
  S.pos = Math.max(0, Math.min(S.orig.duration - 0.01, t));
  if (was) play(); else { draw(); updateTime(); }
}

function onWaveTap(e) {
  if (!S.orig) return;
  const r = ui.canvas.getBoundingClientRect();
  seek(((e.clientX - r.left) / r.width) * S.orig.duration);
}

// ---------- A–B ----------
function setA(t) { S.a = Math.max(0, Math.min(t, S.b - 0.1)); updateAB(); restartLoop(); }
function setB(t) { S.b = Math.min(S.orig.duration, Math.max(t, S.a + 0.1)); updateAB(); restartLoop(); }
function toggleLoop() { S.loop = !S.loop; updateAB(); restartLoop(); }
function clearAB() { S.a = 0; S.b = S.orig ? S.orig.duration : 0; S.loop = false; updateAB(); restartLoop(); }
function restartLoop() { if (S.playing) { pause(); play(); } else draw(); }
function updateAB() {
  ui.loopBtn.classList.toggle('on', S.loop);
  ui.abInfo.textContent = S.orig && (S.a > 0 || S.b < S.orig.duration)
    ? `A ${fmtPrecise(S.a)} → B ${fmtPrecise(S.b)} (${(S.b - S.a).toFixed(1)} s)${S.loop ? ' · loop attivo' : ''}`
    : 'Durante l’ascolto premi A all’inizio del passaggio e B alla fine, poi attiva il loop.';
}
const fmtPrecise = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

// ---------- disegno ----------
function draw() {
  const c = ui.canvas;
  if (!c || !S.peaks || ui.player.hidden) return;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(100, c.clientWidth), h = 110;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const dur = S.orig.duration;
  const px = (t) => (t / dur) * w;
  if (S.a > 0 || S.b < dur) {
    g.fillStyle = S.loop ? 'rgba(38,198,166,0.2)' : 'rgba(255,255,255,0.07)';
    g.fillRect(px(S.a), 0, px(S.b) - px(S.a), h);
  }
  const pos = curPos();
  const n = S.peaks.length;
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const x = i * bw;
    const v = Math.max(1, S.peaks[i] * (h / 2 - 6));
    g.fillStyle = (i / n) * dur <= pos ? '#26c6a6' : '#596070';
    g.fillRect(x, h / 2 - v, Math.max(1, bw - 0.3), v * 2);
  }
  g.fillStyle = '#eceef2';
  g.fillRect(px(pos) - 1, 0, 2, h);
  g.font = '700 11px system-ui';
  if (S.a > 0 || S.b < dur) {
    g.fillStyle = '#7fe3cd';
    g.fillRect(px(S.a), 0, 2, h); g.fillText('A', px(S.a) + 4, 12);
    g.fillRect(px(S.b) - 2, 0, 2, h); g.fillText('B', px(S.b) - 12, 12);
  }
}

function updateTime() {
  if (!S.orig) return;
  ui.time.textContent = `${fmtTime(curPos())} / ${fmtTime(S.orig.duration)}` + (S.speed !== 1 ? ` · ${Math.round(S.speed * 100)}%` : '') + (S.semis ? ` · ${S.semis > 0 ? '+' : ''}${S.semis} st` : '');
}

// ---------- diario ----------
function endPractice() {
  if (S.playStarted) { S.playedSec += (Date.now() - S.playStarted) / 1000; S.playStarted = 0; }
  keepAwake(false);
}
function flushPractice() {
  if (S.playing) { endPractice(); S.playStarted = Date.now(); }
  if (S.playedSec >= 10) {
    logSession({ module: 'slowdown', label: `Rallentatore: ${S.name} (${Math.round(S.speed * 100)}%)`, seconds: S.playedSec });
  }
  S.playedSec = 0;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPractice(); });

export default {
  id: 'slowdown',
  title: 'Rallentatore',
  short: 'Rallenta',
  desc: 'Apri un brano e rallentalo senza cambiare intonazione, cambia tonalità, ripeti un passaggio, esalta la chitarra.',
  icon: ICON,
  mount,
  show() { setTimeout(draw, 0); },
  hide() { flushPractice(); },
};
