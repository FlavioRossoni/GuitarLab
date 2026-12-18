// Libreria degli accordi per chitarra: posizioni (aperte e barré), note, diagrammi SVG
import { mod12, pcName, INTERVAL_NAMES } from './theory.js';

// Corde a vuoto dell'accordatura standard, dalla 6ª (Mi grave) alla 1ª (Mi cantino)
export const STD = [40, 45, 50, 55, 59, 64];

export const QUALITIES = [
  ['maj', 'maggiore', ''], ['min', 'minore', 'm'], ['7', 'settima', '7'], ['maj7', 'settima maggiore', 'maj7'],
  ['m7', 'minore settima', 'm7'], ['m7b5', 'semidiminuito', 'm7b5'], ['dim7', 'diminuito', 'dim7'],
  ['sus2', 'sus2', 'sus2'], ['sus4', 'sus4', 'sus4'], ['6', 'sesta', '6'], ['m6', 'minore sesta', 'm6'],
  ['9', 'nona', '9'], ['add9', 'add9', 'add9'], ['5', 'power chord', '5'],
];
export const SUFFIX = { ...Object.fromEntries(QUALITIES.map((q) => [q[0], q[2]])), dim: 'dim' };

export const CHORD_IV = {
  maj: [0, 4, 7], min: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9], dim: [0, 3, 6, 9], sus2: [0, 2, 7], sus4: [0, 5, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
  9: [0, 4, 7, 10, 14], add9: [0, 4, 7, 14], 5: [0, 7],
};

// Forme mobili: tasti relativi alla fondamentale (null = corda non suonata), dalla 6ª alla 1ª corda
const E_SHAPE = { // fondamentale sulla 6ª corda
  maj: [0, 2, 2, 1, 0, 0], min: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], maj7: [0, null, 1, 1, 0, null],
  m7: [0, 2, 0, 0, 0, 0], m7b5: [0, null, 0, 0, -1, null], dim7: [0, null, -1, 0, -1, null], sus2: [0, 2, 4, 4, 0, 0],
  sus4: [0, 2, 2, 2, 0, 0], 6: [0, 2, 2, 1, 2, 0], m6: [0, 2, 2, 0, 2, 0], 9: [0, 2, 0, 1, 0, 2],
  add9: [0, 2, 2, 1, 0, 2], 5: [0, 2, 2, null, null, null],
};
const A_SHAPE = { // fondamentale sulla 5ª corda
  maj: [null, 0, 2, 2, 2, 0], min: [null, 0, 2, 2, 1, 0], 7: [null, 0, 2, 0, 2, 0], maj7: [null, 0, 2, 1, 2, 0],
  m7: [null, 0, 2, 0, 1, 0], m7b5: [null, 0, 1, 0, 1, null], dim7: [null, 0, 1, 2, 1, 2], sus2: [null, 0, 2, 2, 0, 0],
  sus4: [null, 0, 2, 2, 3, 0], 6: [null, 0, 2, 2, 2, 2], m6: [null, 0, 2, 2, 1, 2], 9: [null, 0, 2, 4, 2, 3],
  add9: [null, 0, 2, 4, 2, 0], 5: [null, 0, 2, 2, null, null],
};
E_SHAPE.dim = E_SHAPE.dim7; A_SHAPE.dim = A_SHAPE.dim7;

// Accordi aperti classici (oltre a quelli di Mi e La, che escono dalle forme mobili al tasto 0)
const OPEN = {
  '0:maj': [null, 3, 2, 0, 1, 0], '0:7': [null, 3, 2, 3, 1, 0], '0:maj7': [null, 3, 2, 0, 0, 0], '0:add9': [null, 3, 2, 0, 3, 0],
  '2:maj': [null, null, 0, 2, 3, 2], '2:min': [null, null, 0, 2, 3, 1], '2:7': [null, null, 0, 2, 1, 2], '2:maj7': [null, null, 0, 2, 2, 2],
  '2:m7': [null, null, 0, 2, 1, 1], '2:sus4': [null, null, 0, 2, 3, 3], '2:sus2': [null, null, 0, 2, 3, 0], '2:5': [null, null, 0, 2, 3, null],
  '7:maj': [3, 2, 0, 0, 0, 3], '7:7': [3, 2, 0, 0, 0, 1], '7:maj7': [3, 2, 0, 0, 0, 2], '7:6': [3, 2, 0, 0, 0, 0],
  '5:maj7': [null, null, 3, 2, 1, 0], '11:7': [null, 2, 1, 2, 0, 2],
};

function shapeAt(shape, r) {
  if (!shape) return null;
  if (shape.some((o) => o != null && o + r < 0)) r += 12;
  return shape.map((o) => (o == null ? null : o + r));
}

// Tutte le posizioni utili di un accordo (pc = classe della nota 0..11)
export function voicings(pc, q) {
  const out = [];
  const open = OPEN[`${mod12(pc)}:${q}`];
  if (open) out.push({ kind: 'open', label: 'Aperto', frets: open });
  const rE = mod12(pc - 4), rA = mod12(pc - 9);
  const e = shapeAt(E_SHAPE[q], rE), a = shapeAt(A_SHAPE[q], rA);
  const add = (frets, kind, r, label) => {
    if (!frets) return;
    const isOpen = frets.every((f) => f == null || f <= 3) && frets.some((f) => f === 0);
    out.push({ kind: isOpen ? 'open' : kind, label: isOpen ? 'Aperto' : label, frets, barre: isOpen ? null : r });
  };
  add(e, 'e', frets0(e), `Barré sulla 6ª corda`);
  add(a, 'a', frets0(a), `Barré sulla 5ª corda`);
  // niente doppioni
  const seen = new Set();
  return out
    .filter((v) => { const k = v.frets.join(','); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((x, y) => (x.kind === 'open' ? 0 : 1) - (y.kind === 'open' ? 0 : 1) || frets0(x.frets) - frets0(y.frets));
}
const frets0 = (fr) => (fr ? Math.min(...fr.filter((f) => f != null)) : 0);

// La posizione più comoda: aperta se c'è, altrimenti il barré più vicino al capotasto
export function bestVoicing(pc, q) {
  const vs = voicings(pc, q);
  const open = vs.find((v) => v.kind === 'open');
  if (open) return open;
  return vs.sort((x, y) => frets0(x.frets) - frets0(y.frets))[0];
}

// Note MIDI suonate (corda per corda) con eventuale capotasto
export function sounding(v, capo = 0) {
  return v.frets.map((f, i) => (f == null ? null : { string: 6 - i, midi: STD[i] + f + capo })).filter(Boolean);
}

export function chordName(pc, q, flat = false) { return pcName(pc, flat) + (SUFFIX[q] ?? ''); }
export function chordNotes(pc, q) { return CHORD_IV[q].map((iv) => ({ pc: mod12(pc + iv), iv: iv === 14 ? '9' : INTERVAL_NAMES[mod12(iv)] })); }

// Diagramma SVG: corde verticali (6ª a sinistra), tasti orizzontali
export function diagramSVG(v, { name = '', rootPc = null, width = 104, cls = '' } = {}) {
  const fr = v.frets.filter((f) => f != null && f > 0);
  const maxF = fr.length ? Math.max(...fr) : 0, minF = fr.length ? Math.min(...fr) : 0;
  const start = maxF <= 4 ? 1 : minF;
  const rows = 4, sx = 16, gap = 14, top = 34, rh = 17;
  const W = sx * 2 + gap * 5, H = top + rh * rows + 10;
  const X = (i) => sx + i * gap, Y = (f) => top + (f - start + 0.5) * rh;
  let s = `<svg class="chord-diagram ${cls}" viewBox="0 0 ${W} ${H}" width="${width}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${name}">`;
  s += `<text x="${W / 2}" y="13" text-anchor="middle" class="cd-name">${name}</text>`;
  for (let r = 0; r <= rows; r++) {
    const y = top + r * rh;
    s += `<line x1="${X(0)}" y1="${y}" x2="${X(5)}" y2="${y}" class="${r === 0 && start === 1 ? 'cd-nut' : 'cd-fret'}"/>`;
  }
  for (let i = 0; i < 6; i++) s += `<line x1="${X(i)}" y1="${top}" x2="${X(i)}" y2="${top + rh * rows}" class="cd-string"/>`;
  if (start > 1) s += `<text x="${X(5) + 5}" y="${top + rh * 0.5 + 4}" class="cd-fretnum">${start}</text>`;
  // barré
  if (v.barre && v.barre >= start) {
    const idx = v.frets.map((f, i) => (f === v.barre ? i : -1)).filter((i) => i >= 0);
    if (idx.length >= 2) {
      const a = Math.min(...idx), b = 5;
      s += `<rect x="${X(a) - 5}" y="${Y(v.barre) - 5}" width="${X(b) - X(a) + 10}" height="10" rx="5" class="cd-barre"/>`;
    }
  }
  v.frets.forEach((f, i) => {
    if (f == null) s += `<text x="${X(i)}" y="${top - 6}" text-anchor="middle" class="cd-x">×</text>`;
    else if (f === 0) s += `<circle cx="${X(i)}" cy="${top - 9}" r="3.6" class="cd-open"/>`;
    else {
      const isRoot = rootPc != null && mod12(STD[i] + f - rootPc) === 0;
      s += `<circle cx="${X(i)}" cy="${Y(f)}" r="5.4" class="${isRoot ? 'cd-dot cd-root' : 'cd-dot'}"/>`;
    }
  });
  return s + '</svg>';
}
