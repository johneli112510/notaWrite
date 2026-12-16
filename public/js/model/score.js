// The editable score graph. This is the single source of truth.
// MusicXML and MEI are produced from it; neither is ever held as the live score.

import { Rational, durationToRational, meterToRational } from './rational.js';

let idCounter = 0;
// Client-side IDs so offline edits never wait on a server.
export function newId(prefix = 'e') {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export const PITCH_NAMES = ['c', 'd', 'e', 'f', 'g', 'a', 'b'];
export const ACCIDENTALS = [null, 's', 'f', 'n', 'ss', 'ff'];

export const CLEFS = {
  treble: { shape: 'G', line: 2, label: 'Treble' },
  bass: { shape: 'F', line: 4, label: 'Bass' },
  alto: { shape: 'C', line: 3, label: 'Alto' },
};

// --- construction ---------------------------------------------------------

export function makeNote({ pname = 'c', oct = 4, accid = null, dur = 4, dots = 0 } = {}) {
  return { id: newId('n'), kind: 'note', pname, oct, accid, dur, dots, tie: null, artic: [] };
}

export function makeRest({ dur = 4, dots = 0 } = {}) {
  return { id: newId('r'), kind: 'rest', dur, dots };
}

export function makeChord({ notes = [], dur = 4, dots = 0 } = {}) {
  // Each notehead carries its own id: Verovio's timemap reports chords note by
  // note, so without these the chord would render fine and play silently.
  return {
    id: newId('c'),
    kind: 'chord',
    dur,
    dots,
    notes: notes.map((n) => ({ accid: null, ...n, id: n.id || newId('cn') })),
    tie: null,
    artic: [],
  };
}

// Every sounding pitch in an element, each with the id Verovio will report.
export function soundingNotes(el) {
  if (el.kind === 'note') return [el];
  if (el.kind === 'chord') return el.notes;
  return [];
}

export function makeVoice(n = 1, elements = []) {
  return { id: newId('v'), n, elements };
}

export function makeMeasure({ voices = null } = {}) {
  return { id: newId('m'), meter: null, keySig: null, voices: voices || [makeVoice(1, [])] };
}

export function makePart({ name = 'Piano', abbr = 'Pno.', clef = 'treble', sound = 'piano', measures = 4 } = {}) {
  return {
    id: newId('p'), name, abbr, clef, sound,
    measures: Array.from({ length: measures }, () => makeMeasure()),
  };
}

export function makeScore({ title = 'Untitled', composer = '', parts = null } = {}) {
  return {
    id: newId('s'),
    title,
    composer,
    scoreDef: { meterCount: 4, meterUnit: 4, keySig: 0, tempo: 96 },
    parts: parts || [makePart({})],
  };
}

// --- traversal ------------------------------------------------------------

export function* iterElements(score) {
  for (const part of score.parts) {
    for (let mi = 0; mi < part.measures.length; mi++) {
      const measure = part.measures[mi];
      for (let vi = 0; vi < measure.voices.length; vi++) {
        const voice = measure.voices[vi];
        for (let ei = 0; ei < voice.elements.length; ei++) {
          yield { element: voice.elements[ei], part, measure, voice, mi, vi, ei };
        }
      }
    }
  }
}

export function findElement(score, elementId) {
  for (const hit of iterElements(score)) {
    if (hit.element.id === elementId) return hit;
  }
  return null;
}

export function findMeasure(score, measureId) {
  for (const part of score.parts) {
    const mi = part.measures.findIndex((m) => m.id === measureId);
    if (mi !== -1) return { part, measure: part.measures[mi], mi };
  }
  return null;
}

export function getVoice(score, partId, mi, vi) {
  const part = score.parts.find((p) => p.id === partId);
  if (!part) return null;
  const measure = part.measures[mi];
  if (!measure) return null;
  return measure.voices[vi] || null;
}

// --- measurement ----------------------------------------------------------

export function elementDuration(el) {
  return durationToRational(el.dur, el.dots, el.tuplet || null);
}

export function voiceDuration(voice) {
  return voice.elements.reduce((acc, el) => acc.add(elementDuration(el)), Rational.zero());
}

// The time signature in force at a given bar, following any mid-score change.
export function meterAt(score, part, mi) {
  let count = score.scoreDef.meterCount;
  let unit = score.scoreDef.meterUnit;
  for (let i = 0; i <= mi && i < part.measures.length; i++) {
    const m = part.measures[i];
    if (m.meter) { count = m.meter.count; unit = m.meter.unit; }
  }
  return { count, unit };
}

// How a bar stands against its meter. The recognizer's beat-constraint layer
// and the editor's bar colouring both read this.
export function measureFill(score, part, mi) {
  const { count, unit } = meterAt(score, part, mi);
  const capacity = meterToRational(count, unit);
  const measure = part.measures[mi];
  let worst = null;
  for (const voice of measure.voices) {
    const filled = voiceDuration(voice);
    const c = filled.cmp(capacity);
    const state = c === 0 ? 'exact' : c < 0 ? 'short' : 'over';
    if (!worst || (state === 'over') || (state === 'short' && worst.state === 'exact')) {
      worst = { state, filled, capacity };
    }
  }
  return worst || { state: 'short', filled: Rational.zero(), capacity };
}

// --- pitch helpers --------------------------------------------------------

const STEP_SEMITONES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const ACCID_SEMITONES = { s: 1, f: -1, n: 0, ss: 2, ff: -2 };

export function midiOf(note, keySigFifths = 0) {
  let semis = STEP_SEMITONES[note.pname];
  if (note.accid) {
    semis += ACCID_SEMITONES[note.accid] || 0;
  } else {
    semis += keySignatureAlteration(note.pname, keySigFifths);
  }
  return (note.oct + 1) * 12 + semis;
}

// Sharps follow F C G D A E B; flats run the other way.
const SHARP_ORDER = ['f', 'c', 'g', 'd', 'a', 'e', 'b'];
export function keySignatureAlteration(pname, fifths) {
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(pname) ? 1 : 0;
  if (fifths < 0) return SHARP_ORDER.slice(0, -fifths).reverse().includes(pname) ? -1 : 0;
  return 0;
}

// Diatonic position, used to turn a y coordinate on the staff into a pitch.
export function diatonicIndex(pname, oct) {
  return oct * 7 + PITCH_NAMES.indexOf(pname);
}

export function fromDiatonicIndex(index) {
  const oct = Math.floor(index / 7);
  const pname = PITCH_NAMES[((index % 7) + 7) % 7];
  return { pname, oct };
}

export function cloneScore(score) {
  return JSON.parse(JSON.stringify(score));
}
