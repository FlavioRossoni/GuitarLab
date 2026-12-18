// Piccole utilità condivise
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) e.append(c);
  return e;
}

export function options(select, entries, selected) {
  select.innerHTML = '';
  for (const [value, label] of entries) {
    const o = document.createElement('option');
    o.value = value; o.textContent = label;
    if (String(value) === String(selected)) o.selected = true;
    select.append(o);
  }
}

// Tap tempo: media degli ultimi intervalli
export function makeTapTempo(onTempo) {
  let taps = [];
  return () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    if (taps.length > 6) taps.shift();
    if (taps.length >= 2) {
      const iv = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
      onTempo(Math.round(60000 / iv));
    }
  };
}

// Schermo sempre acceso mentre suona o accorda (Wake Lock API)
let lock = null;
let wanted = 0;
export async function keepAwake(on) {
  wanted = Math.max(0, wanted + (on ? 1 : -1));
  try {
    if (wanted > 0 && !lock && 'wakeLock' in navigator) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (wanted === 0 && lock) {
      await lock.release(); lock = null;
    }
  } catch (e) { /* non supportato o negato */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wanted > 0 && !lock) { wanted--; keepAwake(true); }
});

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Controllo BPM riutilizzabile: − / numero / + / slider / tap
export function bpmControl({ value, min = 30, max = 300, onChange }) {
  const num = el('input', { type: 'number', class: 'bpm-num', min, max, value, inputmode: 'numeric', 'aria-label': 'BPM' });
  const slider = el('input', { type: 'range', min, max, value, class: 'bpm-slider', 'aria-label': 'Tempo' });
  const set = (v) => {
    v = clamp(Math.round(Number(v) || value), min, max);
    num.value = v; slider.value = v; value = v;
    onChange(v);
  };
  const tap = makeTapTempo((v) => set(v));
  const root = el('div', { class: 'bpm-control' },
    el('div', { class: 'bpm-row' },
      el('button', { class: 'btn round', onclick: () => set(value - 1), 'aria-label': 'Diminuisci' }, '−'),
      el('div', { class: 'bpm-display' }, num, el('span', { class: 'bpm-label' }, 'BPM')),
      el('button', { class: 'btn round', onclick: () => set(value + 1), 'aria-label': 'Aumenta' }, '+'),
    ),
    el('div', { class: 'bpm-row' }, slider, el('button', { class: 'btn tap', onclick: tap }, 'TAP')),
  );
  num.addEventListener('change', () => set(num.value));
  slider.addEventListener('input', () => set(slider.value));
  return { root, set, get: () => value };
}
