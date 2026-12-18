// Teoria musicale di base: note, frequenze, accordature, scale.
import { settings } from './settings.js';

export const NAMES_EN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NAMES_IT = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
export const NAMES_EN_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const NAMES_IT_FLAT = ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si'];

export const mod12 = (n) => ((n % 12) + 12) % 12;

export function pcName(pc, flat = false) {
  const it = settings.get('notation') === 'it';
  const table = it ? (flat ? NAMES_IT_FLAT : NAMES_IT) : (flat ? NAMES_EN_FLAT : NAMES_EN);
  return table[mod12(pc)];
}

export function noteName(midi, withOctave = true, flat = false) {
  const n = pcName(midi, flat);
  return withOctave ? n + (Math.floor(midi / 12) - 1) : n;
}

export const midiToFreq = (m, a4 = settings.get('a4')) => a4 * Math.pow(2, (m - 69) / 12);
export const freqToMidi = (f, a4 = settings.get('a4')) => 69 + 12 * Math.log2(f / a4);

// Accordature: note MIDI dalla corda più grave (6ª) alla più acuta (1ª)
export const TUNINGS = {
  std: { label: 'Standard (Mi La Re Sol Si Mi)', notes: [40, 45, 50, 55, 59, 64], standard: true },
  dropD: { label: 'Drop D (Re La Re Sol Si Mi)', notes: [38, 45, 50, 55, 59, 64] },
  halfDown: { label: 'Mezzo tono sotto (Mib Lab Reb Solb Sib Mib)', notes: [39, 44, 49, 54, 58, 63] },
  fullDown: { label: 'Un tono sotto (Re Sol Do Fa La Re)', notes: [38, 43, 48, 53, 57, 62] },
  dropC: { label: 'Drop C (Do Sol Do Fa La Re)', notes: [36, 43, 48, 53, 57, 62] },
  openG: { label: 'Open G (Re Sol Re Sol Si Re)', notes: [38, 43, 50, 55, 59, 62] },
  openD: { label: 'Open D (Re La Re Fa# La Re)', notes: [38, 45, 50, 54, 57, 62] },
  openE: { label: 'Open E (Mi Si Mi Sol# Si Mi)', notes: [40, 47, 52, 56, 59, 64] },
  dadgad: { label: 'DADGAD (Re La Re Sol La Re)', notes: [38, 45, 50, 55, 57, 62] },
  seven: { label: '7 corde (Si Mi La Re Sol Si Mi)', notes: [35, 40, 45, 50, 55, 59, 64] },
};

export function currentTuning() {
  return TUNINGS[settings.get('tuning')] || TUNINGS.std;
}

// Scale e arpeggi (intervalli in semitoni dalla tonica)
export const SCALES = {
  major: { label: 'Maggiore (ionica)', iv: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minore naturale (eolia)', iv: [0, 2, 3, 5, 7, 8, 10] },
  pentMaj: { label: 'Pentatonica maggiore', iv: [0, 2, 4, 7, 9] },
  pentMin: { label: 'Pentatonica minore', iv: [0, 3, 5, 7, 10] },
  blues: { label: 'Blues', iv: [0, 3, 5, 6, 7, 10] },
  dorian: { label: 'Dorica', iv: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Frigia', iv: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { label: 'Lidia', iv: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { label: 'Misolidia', iv: [0, 2, 4, 5, 7, 9, 10] },
  locrian: { label: 'Locria', iv: [0, 1, 3, 5, 6, 8, 10] },
  harmMin: { label: 'Minore armonica', iv: [0, 2, 3, 5, 7, 8, 11] },
  melMin: { label: 'Minore melodica', iv: [0, 2, 3, 5, 7, 9, 11] },
  chromatic: { label: 'Cromatica', iv: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  arpMaj: { label: 'Arpeggio maggiore', iv: [0, 4, 7] },
  arpMin: { label: 'Arpeggio minore', iv: [0, 3, 7] },
  arpDom7: { label: 'Arpeggio 7 (dominante)', iv: [0, 4, 7, 10] },
  arpMaj7: { label: 'Arpeggio maj7', iv: [0, 4, 7, 11] },
  arpMin7: { label: 'Arpeggio m7', iv: [0, 3, 7, 10] },
  arpHalfDim: { label: 'Arpeggio m7b5', iv: [0, 3, 6, 10] },
};

export const INTERVAL_NAMES = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];

// Sceglie corda e tasto per una nota, restando vicino alla posizione precedente
export function placeOnFretboard(midi, tuning, prevFret = 3, maxFret = 15) {
  let best = null;
  tuning.forEach((open, s) => {
    const fret = midi - open;
    if (fret < 0 || fret > maxFret) return;
    // costo: distanza dalla posizione precedente + leggera preferenza per corde vuote/basse posizioni
    const cost = Math.abs(fret - prevFret) + (fret === 0 ? -0.5 : 0) + fret * 0.05;
    if (!best || cost < best.cost) best = { string: s, fret, cost };
  });
  return best;
}
