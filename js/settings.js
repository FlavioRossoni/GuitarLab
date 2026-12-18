// Impostazioni persistenti (localStorage) con valori predefiniti
const DEFAULTS = {
  notation: 'it',      // 'it' = Do Re Mi, 'en' = C D E
  tuning: 'std',
  a4: 440,
  bpm: 100,
  clickSound: 'beep',
  volume: 0.9,
  guitarTone: 'acoustic', // acoustic | electric | dist
  recLatencyMs: null, // null = stima automatica
};

const KEY = 'guitarlab.settings.v1';
let data = { ...DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  data = { ...DEFAULTS, ...saved };
} catch (e) { /* storage non disponibile */ }

const listeners = new Set();

export const settings = {
  get(k) { return data[k]; },
  set(k, v) {
    data[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignora */ }
    listeners.forEach((fn) => fn(k, v));
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
