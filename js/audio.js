// Motore audio condiviso: AudioContext, bus di mixaggio, suoni sintetizzati e transport (scheduler)
import { settings } from './settings.js';
import { midiToFreq } from './theory.js';

let ctx = null;
let master = null;
let noiseBuf = null;
export const bus = {};           // click, drums, guitar, tone, pad
let openHatGain = null;          // per il "choke" dell'hi-hat aperto

export function getCtx() { return ctx; }
export function getMaster() { return master; }

export function setAudioSession(type) {
  // Safari 16.4+: 'playback' suona anche con l'interruttore silenzioso attivo
  try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { /* non supportato */ }
}

export async function ensureAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;

    master = ctx.createGain();
    master.gain.value = settings.get('volume');
    master.connect(comp);
    comp.connect(ctx.destination);

    for (const name of ['click', 'drums', 'guitar', 'bass', 'tone', 'pad']) {
      bus[name] = ctx.createGain();
      bus[name].connect(master);
    }
    bus.drums.gain.value = 0.8;
    bus.guitar.gain.value = 0.9;
    bus.bass.gain.value = 0.7;
    bus.pad.gain.value = 0.35;

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Sblocco audio per iOS: un buffer silenzioso dentro il gesto dell'utente
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);

    settings.onChange((k, v) => { if (k === 'volume' && master) master.gain.value = v; if (k === 'guitarTone') setGuitarTone(v); });
    setGuitarTone();
  }
  if (ctx.state !== 'running') {
    try { await ctx.resume(); } catch (e) { /* ignora */ }
  }
  return ctx;
}

// ---------- utilità ----------
function env(g, t, peak, attack, decay) {
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function noise(t, dur) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur);
  return src;
}

// ---------- click del metronomo ----------
// level: 2 = accento, 1 = battito, 0 = suddivisione
export function click(t, level = 1, sound = settings.get('clickSound')) {
  const out = bus.click;
  if (sound === 'wood') {
    const f = [620, 820, 1150][level];
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.01);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = f * 1.2; bp.Q.value = 3;
    const g = ctx.createGain();
    env(g, t, [0.5, 0.9, 1.2][level], 0.001, 0.06);
    o.connect(bp).connect(g).connect(out);
    o.start(t); o.stop(t + 0.1);
  } else if (sound === 'hat') {
    const n = noise(t, 0.1);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = level === 2 ? 5000 : 8000;
    const g = ctx.createGain();
    env(g, t, [0.25, 0.5, 0.9][level], 0.001, level === 2 ? 0.08 : 0.04);
    n.connect(hp).connect(g).connect(out);
  } else {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = [990, 1320, 1760][level];
    const g = ctx.createGain();
    env(g, t, [0.3, 0.6, 0.9][level], 0.001, 0.05);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + 0.08);
  }
}

// ---------- batteria sintetizzata ----------
export const drums = {
  kick(t, v = 1) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    const g = ctx.createGain();
    env(g, t, 1.1 * v, 0.002, 0.42);
    o.connect(g).connect(bus.drums);
    o.start(t); o.stop(t + 0.5);
    // attacco "beater"
    const n = noise(t, 0.02);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    const g2 = ctx.createGain(); env(g2, t, 0.25 * v, 0.001, 0.015);
    n.connect(lp).connect(g2).connect(bus.drums);
  },
  snare(t, v = 1) {
    const n = noise(t, 0.25);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
    const g = ctx.createGain(); env(g, t, 0.7 * v, 0.001, 0.18);
    n.connect(hp).connect(g).connect(bus.drums);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const g2 = ctx.createGain(); env(g2, t, 0.55 * v, 0.001, 0.09);
    o.connect(g2).connect(bus.drums);
    o.start(t); o.stop(t + 0.15);
  },
  hat(t, v = 1) {
    if (openHatGain) { // choke dell'hi-hat aperto
      openHatGain.gain.cancelScheduledValues(t);
      openHatGain.gain.setTargetAtTime(0.0001, t, 0.01);
      openHatGain = null;
    }
    const n = noise(t, 0.08);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7500;
    const g = ctx.createGain(); env(g, t, 0.32 * v, 0.001, 0.045);
    n.connect(hp).connect(g).connect(bus.drums);
  },
  openhat(t, v = 1) {
    const n = noise(t, 0.45);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
    const g = ctx.createGain(); env(g, t, 0.3 * v, 0.002, 0.35);
    n.connect(hp).connect(g).connect(bus.drums);
    openHatGain = g;
  },
  ride(t, v = 1) {
    const n = noise(t, 0.7);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 6500; bp.Q.value = 0.8;
    const g = ctx.createGain(); env(g, t, 0.22 * v, 0.002, 0.6);
    n.connect(bp).connect(g).connect(bus.drums);
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 3150;
    const g2 = ctx.createGain(); env(g2, t, 0.035 * v, 0.001, 0.5);
    o.connect(g2).connect(bus.drums); o.start(t); o.stop(t + 0.6);
  },
  rim(t, v = 1) {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 1700;
    const g = ctx.createGain(); env(g, t, 0.45 * v, 0.001, 0.035);
    o.connect(g).connect(bus.drums); o.start(t); o.stop(t + 0.06);
    const n = noise(t, 0.03);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500;
    const g2 = ctx.createGain(); env(g2, t, 0.3 * v, 0.001, 0.02);
    n.connect(bp).connect(g2).connect(bus.drums);
  },
  clap(t, v = 1) {
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    [0, 0.011, 0.022].forEach((d) => {
      g.gain.setValueAtTime(0.6 * v, t + d);
      g.gain.exponentialRampToValueAtTime(0.05, t + d + 0.009);
    });
    g.gain.setValueAtTime(0.5 * v, t + 0.033);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    noise(t, 0.25).connect(bp).connect(g).connect(bus.drums);
  },
  tom(t, v = 1, pitch = 110) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(pitch * 1.4, t);
    o.frequency.exponentialRampToValueAtTime(pitch, t + 0.08);
    const g = ctx.createGain(); env(g, t, 0.8 * v, 0.002, 0.3);
    o.connect(g).connect(bus.drums); o.start(t); o.stop(t + 0.4);
  },
};

// ---------- chitarra sintetizzata (Karplus-Strong) ----------
// Ogni nota è una corda pizzicata simulata: rumore iniziale che passa in un anello di ritardo con perdite.
// I buffer vengono calcolati una volta e riusati (cache LRU).
const ksCache = new Map();
const KS = {
  acoustic: { decay: 0.9966, bright: 0.9, dur: 2.6 },
  electric: { decay: 0.9982, bright: 0.55, dur: 2.4 },
  mute: { decay: 0.90, bright: 0.35, dur: 0.12 },
};
function ksBuffer(midi, kind) {
  const key = kind + ':' + midi;
  if (ksCache.has(key)) { const b = ksCache.get(key); ksCache.delete(key); ksCache.set(key, b); return b; }
  const sr = ctx.sampleRate, T = KS[kind] || KS.acoustic;
  const f = midiToFreq(midi);
  const n = Math.floor(sr * T.dur);
  const P = Math.max(2, sr / f - 0.5), Ni = Math.floor(P), fr = P - Ni;
  const y = new Float32Array(n);
  let lp = 0, mean = 0;
  const ex = Math.min(n, Ni + 2);
  for (let i = 0; i < ex; i++) { lp += T.bright * ((Math.random() * 2 - 1) - lp); y[i] = lp; mean += lp; }
  mean /= ex;
  for (let i = 0; i < ex; i++) y[i] -= mean; // niente componente continua
  for (let i = ex; i < n; i++) {
    const a = y[i - Ni] + y[i - Ni - 1], b = y[i - Ni - 1] + y[i - Ni - 2];
    y[i] = T.decay * 0.5 * ((1 - fr) * a + fr * b);
  }
  const fade = Math.min(n, Math.floor(sr * 0.02));
  for (let i = 0; i < fade; i++) y[n - 1 - i] *= i / fade;
  const buf = ctx.createBuffer(1, n, sr);
  buf.copyToChannel(y, 0);
  ksCache.set(key, buf);
  if (ksCache.size > 140) ksCache.delete(ksCache.keys().next().value);
  return buf;
}

// Catena del timbro: acustica, elettrica pulita, elettrica distorta
let guitarIn = null, toneNodes = [];
function makeDistCurve(k) {
  const c = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}
export function setGuitarTone(tone = settings.get('guitarTone')) {
  if (!ctx) return;
  if (!guitarIn) { guitarIn = ctx.createGain(); }
  guitarIn.disconnect(); toneNodes.forEach((nd) => nd.disconnect());
  const f = (type, freq, q, gain) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = freq; if (q != null) b.Q.value = q; if (gain != null) b.gain.value = gain; return b; };
  if (tone === 'dist') {
    const pre = ctx.createGain(); pre.gain.value = 5;
    const hp = f('highpass', 110, 0.7);
    const ws = ctx.createWaveShaper(); ws.curve = makeDistCurve(3.5); ws.oversample = '4x';
    const scoop = f('peaking', 750, 0.9, -4);
    const cab = f('lowpass', 3300, 0.8);
    const cab2 = f('lowpass', 5200, 0.7);
    const out = ctx.createGain(); out.gain.value = 0.32;
    toneNodes = [pre, hp, ws, scoop, cab, cab2, out];
  } else if (tone === 'electric') {
    const lp = f('lowpass', 4200, 0.7);
    const mid = f('peaking', 1100, 0.8, 2.5);
    const out = ctx.createGain(); out.gain.value = 1.05;
    toneNodes = [mid, lp, out];
  } else {
    const body = f('peaking', 110, 1.1, 4);
    const air = f('highshelf', 3500, null, 3);
    const out = ctx.createGain(); out.gain.value = 0.9;
    toneNodes = [body, air, out];
  }
  let node = guitarIn;
  toneNodes.forEach((nd) => { node.connect(nd); node = nd; });
  node.connect(bus.guitar);
}

// Una nota di chitarra. opts.mute = nota stoppata; opts.kind forza il timbro del buffer; opts.out = destinazione
export function guitarNote(t, midi, dur = 1.5, vel = 0.8, opts = {}) {
  const tone = settings.get('guitarTone');
  const kind = opts.mute ? 'mute' : (opts.kind || (tone === 'acoustic' ? 'acoustic' : 'electric'));
  const buf = ksBuffer(midi, kind);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain();
  const end = t + Math.min(dur, buf.duration);
  g.gain.setValueAtTime(0.6 * vel, t);
  g.gain.setTargetAtTime(0.0001, end, 0.025);
  src.connect(g).connect(opts.out || guitarIn);
  src.start(t); src.stop(end + 0.2);
}

// Pennata: le note (dalla corda grave all'acuta) vengono suonate una dopo l'altra
export function strum(t, midis, { dir = 'down', dur = 1, vel = 0.8, mute = false, spread = 0.011 } = {}) {
  const list = dir === 'up' ? [...midis].reverse() : midis;
  list.forEach((m, i) => guitarNote(t + i * spread, m, dur - i * spread, vel * (1 - i * 0.04), { mute }));
}

// ---------- basso di accompagnamento (sintetizzato) ----------
export function bassNote(t, midi, dur, vel = 1, out = bus.bass) {
  const f = midiToFreq(midi);
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f;
  const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f;
  const g1 = ctx.createGain(); g1.gain.value = 0.55;
  const g2 = ctx.createGain(); g2.gain.value = 0.7;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 1.5;
  const top = Math.min(f * 16, 3200) * (0.55 + 0.45 * vel);
  lp.frequency.setValueAtTime(top, t);
  lp.frequency.setTargetAtTime(Math.max(f * 3.5, 180), t + 0.005, 0.09);

  const amp = ctx.createGain();
  const peak = 0.55 * vel;
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(peak, t + 0.006);
  amp.gain.setTargetAtTime(peak * 0.55, t + 0.01, 0.25);
  amp.gain.setTargetAtTime(0.0001, t + dur, 0.035);

  o1.connect(g1).connect(lp);
  o2.connect(g2).connect(lp);
  lp.connect(amp).connect(out);
  const end = t + dur + 0.25;
  o1.start(t); o2.start(t); o1.stop(end); o2.stop(end);
}

// Suono "piano elettrico" per l'allenamento dell'orecchio (registro medio, chiaro anche dagli altoparlanti)
export function keyNote(t, midi, dur = 1.2, vel = 0.8, out = bus.tone) {
  const f = midiToFreq(midi);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(0.35 * vel, t + 0.005);
  amp.gain.setTargetAtTime(0.0001, t + 0.01, dur / 3);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.setValueAtTime(Math.min(8000, f * 8), t);
  lp.frequency.setTargetAtTime(f * 2.5, t, 0.3);
  lp.connect(amp).connect(out);
  [[1, 'triangle', 0.8], [2, 'sine', 0.35], [3.01, 'sine', 0.12]].forEach(([mul, type, g]) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * mul;
    const gg = ctx.createGain(); gg.gain.value = g;
    o.connect(gg).connect(lp); o.start(t); o.stop(t + dur + 0.5);
  });
}

// Accordo "pad" morbido per accompagnare (usato nelle linee di basso)
export function padChord(t, midis, dur) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.5;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.linearRampToValueAtTime(0.22, t + 0.06);
  amp.gain.setTargetAtTime(0.12, t + 0.1, 0.4);
  amp.gain.setTargetAtTime(0.0001, t + dur - 0.05, 0.05);
  lp.connect(amp).connect(bus.pad);
  midis.forEach((m, i) => {
    const o = ctx.createOscillator();
    o.type = i % 2 ? 'triangle' : 'sawtooth';
    o.frequency.value = midiToFreq(m);
    o.detune.value = (i - 1.5) * 4;
    const g = ctx.createGain(); g.gain.value = o.type === 'sawtooth' ? 0.12 : 0.3;
    o.connect(g).connect(lp);
    o.start(t); o.stop(t + dur + 0.3);
  });
}

// Nota di riferimento per l'accordatore: corda di chitarra acustica, sul bus "tone" (senza distorsione)
export async function referenceTone(midi, dur = 2.5) {
  await ensureAudio();
  guitarNote(ctx.currentTime + 0.02, midi, dur, 1, { kind: 'acoustic', out: bus.tone });
}

// ---------- Transport: scheduler con lookahead ----------
// Un solo "proprietario" alla volta (metronomo, batteria, linee...): avviarne uno ferma gli altri.
function makeTimer(cb) {
  try {
    const code = 'let id=null;onmessage=e=>{clearInterval(id);if(e.data==="start")id=setInterval(()=>postMessage(0),25)}';
    const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    w.onmessage = cb;
    return { start: () => w.postMessage('start'), stop: () => w.postMessage('stop') };
  } catch (e) {
    let id = null;
    return { start: () => { clearInterval(id); id = setInterval(cb, 25); }, stop: () => clearInterval(id) };
  }
}

class Transport {
  constructor() {
    this.bpm = 100;
    this.spb = 4;          // step per battito
    this.swing = 0;        // 0 = dritto, 1 = terzinato pieno (sugli ottavi)
    this.running = false;
    this.owner = null;
    this.onStep = null;
    this.onStop = null;
    this.queue = [];
    this.sessionListeners = new Set();
    this.session = null;
    this.timer = makeTimer(() => this.tick());
    const loop = () => { this.drawVisuals(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  get beatDur() { return 60 / this.bpm; }

  // Ascolta le sessioni concluse (usato dal diario di pratica)
  onSession(fn) { this.sessionListeners.add(fn); }

  async start(owner, { onStep, onStop, spb = 4, swing = 0, label = owner }) {
    if (this.running) this.stop();
    await ensureAudio();
    setAudioSession('playback');
    this.owner = owner;
    this.onStep = onStep;
    this.onStop = onStop;
    this.spb = spb;
    this.swing = swing;
    this.step = 0;
    this.stepInBeat = 0;
    this.beatTime = ctx.currentTime + 0.08;
    this.running = true;
    this.session = { owner, label, started: Date.now(), maxBpm: this.bpm };
    this.tick();
    this.timer.start();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.timer.stop();
    this.queue.length = 0;
    const cb = this.onStop;
    const sess = this.session;
    this.session = null;
    this.owner = null; this.onStep = null; this.onStop = null;
    if (cb) cb();
    if (sess) {
      const label = typeof sess.label === 'function' ? sess.label() : sess.label;
      const out = { module: sess.owner, label, seconds: (Date.now() - sess.started) / 1000, bpm: Math.round(sess.maxBpm) };
      this.sessionListeners.forEach((fn) => { try { fn(out); } catch (e) { console.error(e); } });
    }
  }

  // Posizione (0..1) di uno step dentro il battito, con swing sugli ottavi
  frac(i) {
    let x = i / this.spb;
    if (this.swing > 0 && (this.spb === 2 || this.spb === 4)) {
      const off = 0.5 + this.swing / 6; // 0.5 dritto -> 0.667 terzinato
      x = x < 0.5 ? x * (off / 0.5) : off + (x - 0.5) * ((1 - off) / 0.5);
    }
    return x;
  }

  tick() {
    if (!this.running) return;
    if (this.session && this.bpm > this.session.maxBpm) this.session.maxBpm = this.bpm;
    const until = ctx.currentTime + 0.12;
    for (;;) {
      const t = this.beatTime + this.frac(this.stepInBeat) * this.beatDur;
      if (t >= until) break;
      try { this.onStep(this.step, t); } catch (e) { console.error(e); }
      this.step++;
      this.stepInBeat++;
      if (this.stepInBeat >= this.spb) {
        this.stepInBeat = 0;
        this.beatTime += this.beatDur;
      }
    }
  }

  // Richiama fn quando l'audio programmato per il tempo t viene effettivamente ascoltato
  visual(t, fn) { this.queue.push({ t, fn }); }

  drawVisuals() {
    if (!ctx || !this.queue.length) return;
    const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    while (this.queue.length && this.queue[0].t <= now) {
      const ev = this.queue.shift();
      try { ev.fn(); } catch (e) { console.error(e); }
    }
  }
}

export const transport = new Transport();
