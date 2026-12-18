// AudioWorklet: registra con precisione al campione intervalli di frame richiesti dal thread principale.
// Ingresso 0 = microfono, ingresso 1 = (facoltativo) la base suonata dall'app.
// Ogni lavoro ha un frame di inizio, una fine (anche indefinita) e uno spostamento per canale
// (per compensare la latenza del microfono rispetto alla base).
class RecProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.jobs = [];
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.cmd === 'record') {
        this.jobs.push({
          id: m.id, start: m.start, end: m.end ?? Infinity,
          offsets: m.offsets || [0], chunks: m.offsets ? m.offsets.map(() => []) : [[]], written: 0,
          maxLen: m.maxLen || 48000 * 600,
        });
      } else if (m.cmd === 'stop') {
        const j = this.jobs.find((x) => x.id === m.id);
        if (j) j.end = Math.min(j.end, m.end);
      } else if (m.cmd === 'cancel') {
        this.jobs = this.jobs.filter((x) => x.id !== m.id);
      }
    };
  }

  process(inputs) {
    const n = (inputs[0] && inputs[0][0] && inputs[0][0].length) || 128;
    const frame = currentFrame; // eslint-disable-line no-undef
    for (let j = this.jobs.length - 1; j >= 0; j--) {
      const job = this.jobs[j];
      job.offsets.forEach((off, c) => {
        const from = job.start + off;
        const to = (job.end === Infinity ? Infinity : job.end + off);
        const lo = Math.max(frame, from), hi = Math.min(frame + n, to);
        if (hi > lo) {
          const src = inputs[c] && inputs[c][0];
          const chunk = new Float32Array(hi - lo);
          if (src) chunk.set(src.subarray(lo - frame, hi - frame));
          job.chunks[c].push(chunk);
        }
      });
      const maxOff = Math.max(...job.offsets);
      const done = frame + n >= job.end + maxOff || (frame - job.start) > job.maxLen;
      if (done) {
        const len = Math.min(job.end === Infinity ? job.maxLen : job.end - job.start, job.maxLen);
        const data = job.chunks.map((list) => {
          const out = new Float32Array(Math.max(0, len));
          let o = 0;
          for (const ch of list) { if (o >= out.length) break; out.set(ch.subarray(0, out.length - o), o); o += ch.length; }
          return out;
        });
        this.port.postMessage({ id: job.id, data }, data.map((d) => d.buffer));
        this.jobs.splice(j, 1);
      }
    }
    return true;
  }
}
registerProcessor('guitarlab-rec', RecProcessor);
