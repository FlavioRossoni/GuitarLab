// Accordatore cromatico per chitarra (algoritmo YIN su segnale filtrato e decimato)
import { settings } from './settings.js';
import { ensureAudio, referenceTone, setAudioSession } from './audio.js';
import { noteName, freqToMidi, midiToFreq, currentTuning, TUNINGS } from './theory.js';
import { el, options, keepAwake } from './util.js';

// ---------- rilevamento dell'altezza ----------
export function yin(buf, sr, minF = 26, maxF = 500, threshold = 0.15) {
  const tauMin = Math.max(2, Math.floor(sr / maxF));
  const tauMax = Math.min(Math.floor(sr / minF), Math.floor(buf.length / 2));
  const W = buf.length - tauMax;
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    d[tau] = s;
  }
  // differenza media normalizzata cumulativa
  d[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    run += d[tau];
    d[tau] = run > 0 ? d[tau] * tau / run : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t; break;
    }
  }
  if (tau < 0) { // nessun minimo sotto soglia: prendo il minimo globale se è abbastanza netto
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (d[t] < d[best]) best = t;
    if (d[best] > 0.35) return null;
    tau = best;
  }
  // interpolazione parabolica
  let better = tau;
  if (tau > 1 && tau < tauMax) {
    const a = d[tau - 1], b = d[tau], c = d[tau + 1];
    const den = a - 2 * b + c;
    if (den !== 0) better = tau + (a - c) / (2 * den);
  }
  return { freq: sr / better, clarity: 1 - d[tau] };
}

// ---------- interfaccia ----------
const GAUGE = `
<svg class="gauge" viewBox="0 0 300 175" aria-hidden="true">
  <defs><linearGradient id="gz" x1="0" x2="1"><stop offset="0" stop-color="#ff5d5d"/><stop offset=".4" stop-color="#ffd24a"/><stop offset=".5" stop-color="#3ddc84"/><stop offset=".6" stop-color="#ffd24a"/><stop offset="1" stop-color="#ff5d5d"/></linearGradient></defs>
  <path d="M 37.4 85 A 130 130 0 0 1 262.6 85" fill="none" stroke="url(#gz)" stroke-width="6" stroke-linecap="round" opacity=".55"/>
  <g class="ticks"></g>
  <g class="needle" style="transform-box:view-box;transform-origin:150px 150px">
    <line x1="150" y1="150" x2="150" y2="28" stroke="#eceef2" stroke-width="3" stroke-linecap="round"/>
  </g>
  <circle cx="150" cy="150" r="8" fill="#eceef2"/>
  <text x="22" y="170" fill="#9097a6" font-size="12" font-weight="700">−50</text>
  <text x="143" y="170" fill="#9097a6" font-size="12" font-weight="700">0</text>
  <text x="258" y="170" fill="#9097a6" font-size="12" font-weight="700">+50</text>
</svg>`;

const ICON = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 18a9 9 0 0 1 16 0M12 18 16 9"/><circle cx="12" cy="18" r="1.6" fill="currentColor"/></svg>';

let ui = {};
let running = false;
let stream = null, analyser = null, rafId = 0;
let factor = 4, raw = null, dec = null, srDec = 12000;
let history = [], smoothCents = 0, lastHeard = 0, lastCalc = 0;

function buildStrings() {
  const tuning = currentTuning();
  const n = tuning.notes.length;
  ui.strings.replaceChildren(...tuning.notes.map((m, i) => el('button', {
    class: 'string-btn', 'data-midi': m, title: `Corda ${n - i}: ascolta ${noteName(m)}`,
    onclick: () => referenceTone(m),
  }, noteName(m, false, isFlatTuning()), el('small', {}, String(n - i)))));
  options(ui.tuningSel, Object.entries(TUNINGS).map(([k, t]) => [k, t.label]), settings.get('tuning'));
}
const isFlatTuning = () => settings.get('tuning') === 'halfDown';

function mount(root) {
  ui.display = el('div', { class: 'tuner-display' });
  ui.display.innerHTML = `<div class="tuner-note">–</div><div class="tuner-freq">Premi “Avvia” e suona una corda</div>${GAUGE}<div class="tuner-cents"></div>`;
  ui.note = ui.display.querySelector('.tuner-note');
  ui.freq = ui.display.querySelector('.tuner-freq');
  ui.cents = ui.display.querySelector('.tuner-cents');
  ui.needle = ui.display.querySelector('.needle');
  const ticks = ui.display.querySelector('.ticks');
  for (let c = -50; c <= 50; c += 10) {
    const a = (c / 50) * 60 * Math.PI / 180;
    const r1 = c === 0 ? 108 : 116, r2 = 126;
    const x1 = 150 + r1 * Math.sin(a), y1 = 150 - r1 * Math.cos(a);
    const x2 = 150 + r2 * Math.sin(a), y2 = 150 - r2 * Math.cos(a);
    ticks.insertAdjacentHTML('beforeend', `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9097a6" stroke-width="${c === 0 ? 3 : 1.5}"/>`);
  }
  ui.level = el('div', { class: 'level' }, el('div'));
  ui.btn = el('button', { class: 'btn big primary', onclick: toggle }, 'Avvia accordatore');
  ui.msg = el('div', { class: 'banner', hidden: true });
  ui.strings = el('div', { class: 'strings' });
  ui.tuningSel = el('select', { 'aria-label': 'Accordatura' });
  ui.tuningSel.addEventListener('change', () => settings.set('tuning', ui.tuningSel.value));

  root.append(
    el('div', { class: 'card' }, ui.display, ui.level),
    ui.btn,
    ui.msg,
    el('div', { class: 'card' },
      el('h3', {}, 'Corde – tocca per sentire la nota di riferimento'),
      ui.strings,
      el('div', { style: 'margin-top:12px' }, ui.tuningSel),
      el('p', { class: 'hint' }, 'Consiglio: suona una corda alla volta, a vuoto, e lascia suonare. Con la chitarra acustica tieni il telefono a 20–30 cm dalla buca; con l’elettrica avvicinalo all’amplificatore o collega la chitarra con un’interfaccia audio. Il numero piccolo è il numero della corda (6 = la più grave).'),
    ),
  );
  buildStrings();
  settings.onChange((k) => { if (k === 'tuning' || k === 'notation') buildStrings(); });
}

async function start() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showMsg('Il microfono non è disponibile. L’app deve essere aperta in HTTPS (ad esempio da GitHub Pages) o da localhost.');
    return;
  }
  try {
    const ctx = await ensureAudio();
    setAudioSession('play-and-record');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (ctx.state !== 'running') await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 45;
    const lp1 = ctx.createBiquadFilter(); lp1.type = 'lowpass'; lp1.frequency.value = 1800;
    const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 1800;
    analyser = ctx.createAnalyser();
    // chitarra: note più acute del basso, quindi decimazione più leggera (24 kHz circa) per restare precisi anche sui tasti alti
    factor = Math.max(1, Math.floor(ctx.sampleRate / 22000));
    analyser.fftSize = ctx.sampleRate > 50000 ? 8192 : 4096;
    src.connect(hp).connect(lp1).connect(lp2).connect(analyser);
    raw = new Float32Array(analyser.fftSize);
    dec = new Float32Array(Math.floor(analyser.fftSize / factor));
    srDec = ctx.sampleRate / factor;
    history = [];
    running = true;
    hideMsg();
    ui.btn.textContent = 'Ferma accordatore';
    ui.btn.classList.remove('primary');
    keepAwake(true);
    loop();
  } catch (e) {
    showMsg('Impossibile accedere al microfono: ' + (e.name === 'NotAllowedError'
      ? 'permesso negato. Abilitalo nelle impostazioni del browser/sito.' : e.message));
  }
}

function stop() {
  if (!running) return;
  running = false;
  cancelAnimationFrame(rafId);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; analyser = null;
  setAudioSession('playback');
  ui.btn.textContent = 'Avvia accordatore';
  ui.btn.classList.add('primary');
  ui.display.classList.remove('in-tune');
  ui.level.firstChild.style.width = '0';
  keepAwake(false);
}

const toggle = () => (running ? stop() : start());
const showMsg = (t) => { ui.msg.textContent = t; ui.msg.hidden = false; };
const hideMsg = () => { ui.msg.hidden = true; };

function median(a) { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }

function loop() {
  if (!running) return;
  rafId = requestAnimationFrame(loop);
  const now = performance.now();
  if (now - lastCalc < 33) return; // ~30 analisi al secondo
  lastCalc = now;

  analyser.getFloatTimeDomainData(raw);
  // decimazione (il segnale è già filtrato passa-basso)
  let rms = 0;
  for (let i = 0, j = 0; j < dec.length; j++, i += factor) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += raw[i + k];
    dec[j] = s / factor;
    rms += dec[j] * dec[j];
  }
  rms = Math.sqrt(rms / dec.length);
  ui.level.firstChild.style.width = Math.min(100, rms * 600) + '%';

  if (rms < 0.004) { fade(now); return; }
  const r = yin(dec, srDec, 50, 1100);
  if (!r || r.clarity < 0.75) { fade(now); return; }

  // filtro mediano; un salto di più di un semitono azzera la storia (nuova nota)
  if (history.length && Math.abs(12 * Math.log2(r.freq / median(history))) > 1) history = [];
  history.push(r.freq);
  if (history.length > 5) history.shift();
  const f = median(history);
  lastHeard = now;
  render(f);
}

function fade(now) {
  if (now - lastHeard > 1500) {
    ui.display.style.opacity = '0.45';
    ui.display.classList.remove('in-tune');
    ui.strings.querySelectorAll('.hit').forEach((b) => b.classList.remove('hit'));
  }
}

function render(f) {
  ui.display.style.opacity = '1';
  const m = freqToMidi(f);
  const nearest = Math.round(m);
  const cents = (m - nearest) * 100;
  smoothCents = Math.abs(cents - smoothCents) > 20 ? cents : smoothCents * 0.6 + cents * 0.4;

  const name = noteName(nearest, false, isFlatTuning());
  const oct = Math.floor(nearest / 12) - 1;
  ui.note.innerHTML = `${name}<sub>${oct}</sub>`;
  ui.freq.textContent = `${f.toFixed(1)} Hz · obiettivo ${midiToFreq(nearest).toFixed(1)} Hz`;
  const c = Math.round(smoothCents);
  ui.cents.textContent = Math.abs(c) <= 3 ? '✓ intonato' : (c > 0 ? `+${c} cent · crescente` : `${c} cent · calante`);
  const angle = Math.max(-60, Math.min(60, (smoothCents / 50) * 60));
  ui.needle.style.transform = `rotate(${angle}deg)`;
  ui.display.classList.toggle('in-tune', Math.abs(c) <= 3);

  ui.strings.querySelectorAll('.string-btn').forEach((b) => {
    b.classList.toggle('hit', Number(b.dataset.midi) === nearest);
  });
}

export default {
  id: 'tuner',
  title: 'Accordatore',
  short: 'Accorda',
  icon: ICON,
  mount,
  hide: stop,
};
