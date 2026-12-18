// Web Worker: time-stretching WSOLA (cambia la durata senza cambiare l'intonazione).
// k = durata in uscita / durata in ingresso (k = 2 → metà velocità).
// La ricerca della sovrapposizione migliore si fa su una guida mono decimata, poi si affina a piena risoluzione;
// gli stessi spostamenti si applicano a tutti i canali per non sfasare lo stereo.

self.onmessage = (e) => {
  const { id, channels, sr, k } = e.data;
  const out = wsola(channels, k, sr, (p) => self.postMessage({ id, progress: p }));
  self.postMessage({ id, done: true, channels: out }, out.map((c) => c.buffer));
};

function wsola(chs, k, sr, onProgress = () => {}) {
  const len = chs[0].length;
  const N = 2 ** Math.round(Math.log2(sr * 0.046)); // ~46 ms (2048 campioni a 44.1/48 kHz)
  const Hs = N / 2;
  const Ha = Hs / k;
  const tol = N / 4;
  const outLen = Math.round(len * k);
  const outs = chs.map(() => new Float32Array(outLen + N));

  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  // guida mono a piena risoluzione e decimata
  const mono = new Float32Array(len);
  for (const c of chs) for (let i = 0; i < len; i++) mono[i] += c[i] / chs.length;
  const D = 8;
  const gl = Math.floor(len / D);
  const g = new Float32Array(gl);
  for (let j = 0; j < gl; j++) { let s = 0; for (let q = 0; q < D; q++) s += mono[j * D + q]; g[j] = s / D; }
  const Lc = Math.round(N / 2 / D); // lunghezza di confronto nella guida decimata
  const Lf = N / 4;                 // lunghezza di confronto a piena risoluzione

  const frames = Math.ceil(outLen / Hs) + 1;
  let prev = 0;
  for (let m = 0; m < frames; m++) {
    const nominal = Math.round(m * Ha);
    let pos = nominal;
    if (m > 0) {
      const target = prev + Hs; // continuazione naturale del frame precedente
      const lo = Math.max(0, nominal - tol), hi = Math.min(len - N, nominal + tol);
      if (hi > lo && target + N < len) {
        // ricerca grossolana
        const tD = Math.floor(target / D);
        let best = -Infinity, bestC = Math.floor(nominal / D);
        for (let c = Math.floor(lo / D); c <= Math.floor(hi / D); c++) {
          let dot = 0, en = 1e-9;
          for (let i = 0; i < Lc; i++) { const v = g[c + i]; dot += v * g[tD + i]; en += v * v; }
          const score = dot / Math.sqrt(en);
          if (score > best) { best = score; bestC = c; }
        }
        // affinamento
        let bestF = bestC * D, bestS = -Infinity;
        for (let p = Math.max(lo, bestC * D - D); p <= Math.min(hi, bestC * D + D); p++) {
          let dot = 0, en = 1e-9;
          for (let i = 0; i < Lf; i += 2) { const v = mono[p + i]; dot += v * mono[target + i]; en += v * v; }
          const score = dot / Math.sqrt(en);
          if (score > bestS) { bestS = score; bestF = p; }
        }
        pos = bestF;
      } else pos = Math.min(Math.max(0, nominal), Math.max(0, len - 1));
    }
    const o = m * Hs;
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c], y = outs[c];
      const n = Math.min(N, len - pos, y.length - o);
      for (let i = 0; i < n; i++) y[o + i] += x[pos + i] * win[i];
    }
    prev = pos;
    if (m % 400 === 0) onProgress(m / frames);
  }
  return outs.map((y) => y.slice(0, outLen));
}
