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
  treble8vb: { shape: 'G', line: 2, dis: 8, disPlace: 'below', label: 'Treble 8vb' },
  bass: { shape: 'F', line: 4, label: 'Bass' },
  alto: { shape: 'C', line: 3, label: 'Alto' },
  tenor: { shape: 'C', line: 4, label: 'Tenor' },
  percussion: { shape: 'perc', line: 3, label: 'Percussion' },
};

// How a run of staves is joined at the left edge.
// brace = one player on two staves (piano, harp); bracket = a family (SATB, strings).
export const GROUP_SYMBOLS = {
  brace: { symbol: 'brace', barThru: true, label: 'Brace' },
  bracket: { symbol: 'bracket', barThru: false, label: 'Bracket' },
  none: { symbol: null, barThru: false, label: 'None' },
};

export function makeGroup({ label = '', symbol = 'bracket' } = {}) {
  return { id: newId('g'), label, symbol };
}

// --- construction ---------------------------------------------------------

// Everything that can hang off a note. All optional, all null or empty until
// something is put there, so an untouched note stays small.
function markings() {
  return {
    tie: null,          // 'i' | 't'
    artic: [],          // 'stacc' | 'acc' | 'ten' | 'marc' | 'stacciss'
    ornament: null,     // 'trill' | 'mordent' | 'mordent-upper' | 'turn'
    fermata: false,
    dynam: null,        // 'pp' ... 'ff'
    hairpin: null,      // 'cres' | 'dim' - runs to the next dynamic or bar end
    slur: false,        // slurs to the following note
    grace: null,        // 'acc' | 'unacc'
    tuplet: null,       // { id, num, numbase }
    // One entry per verse, indexed by verse - 1. A hole is a verse that has no
    // syllable on this note, which is normal and must survive round-trips.
    // { text, con } where con is '' | 'd' (hyphen to the next syllable) |
    // 'u' (extender line held to the next word).
    lyrics: [],
  };
}

/// Longest verse number in use anywhere in the score, so the UI knows how many
/// verse rows to offer without the caller walking the score itself.
export function verseCount(score) {
  let most = 0;
  for (const part of score.parts) {
    for (const measure of part.measures) {
      for (const voice of measure.voices) {
        for (const el of voice.elements) {
          if (el.lyrics) most = Math.max(most, el.lyrics.length);
        }
      }
    }
  }
  return most;
}

/// Where each syllable sits in its word, which both notation formats must
/// agree on. It depends on the syllable before it in the same verse - and a
/// hyphenated word can cross a barline - so this walks a whole part in order
/// and stamps the answer per element, before anything is written.
export function wordPositions(part) {
  const at = new Map();   // element id -> { [verse]: 'i' | 'm' | 't' }
  const open = new Map(); // verse -> the previous syllable ended with a hyphen
  for (const measure of part.measures) {
    for (const voice of measure.voices) {
      for (const el of voice.elements) {
        if (!el.lyrics || !el.lyrics.length) continue;
        const row = {};
        el.lyrics.forEach((syl, i) => {
          if (!syl || !syl.text) return;         // a hole keeps the verse's state
          const verse = i + 1;
          const dashes = syl.con === 'd';
          const joined = open.get(verse) === true;
          if (joined && dashes) row[verse] = 'm';
          else if (joined) row[verse] = 't';
          else if (dashes) row[verse] = 'i';
          open.set(verse, dashes);
        });
        if (Object.keys(row).length) at.set(el.id, row);
      }
    }
  }
  return at;
}

/// The syllable on an element for a given verse, or null.
export function sylAt(element, verse) {
  const row = element.lyrics && element.lyrics[verse - 1];
  return row && row.text ? row : null;
}

/// A copy of an element's lyrics with one verse set or cleared. Returned rather
/// than mutated so it can go straight into a patchElement op and be undone.
export function withSyl(element, verse, syl) {
  const next = (element.lyrics || []).slice();
  while (next.length < verse) next.push(null);
  next[verse - 1] = syl;
  while (next.length && !next[next.length - 1]) next.pop();
  return next;
}

export const ARTICULATIONS = {
  stacc: 'Staccato',
  acc: 'Accent',
  ten: 'Tenuto',
  marc: 'Marcato',
  stacciss: 'Staccatissimo',
};

export const ORNAMENTS = {
  trill: 'Trill',
  mordent: 'Mordent',
  'mordent-upper': 'Upper mordent',
  turn: 'Turn',
};

export const DYNAMICS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sf', 'fp'];

export const BARLINES = {
  '': 'Normal',
  dbl: 'Double',
  end: 'Final',
  rptstart: 'Repeat start',
  rptend: 'Repeat end',
  rptboth: 'Repeat both',
};

export function makeNote({ pname = 'c', oct = 4, accid = null, dur = 4, dots = 0 } = {}) {
  return { id: newId('n'), kind: 'note', pname, oct, accid, dur, dots, ...markings() };
}

export function makeRest({ dur = 4, dots = 0 } = {}) {
  return { id: newId('r'), kind: 'rest', dur, dots, fermata: false, tuplet: null };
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
    ...markings(),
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
  return {
    id: newId('m'),
    // Each of these is null until something changes at this bar. A change
    // holds from here until the next one, which is how every notation program
    // behaves and what makes one score able to carry several of each.
    meter: null,     // { count, unit }  - applies to every part
    keySig: null,    // fifths            - applies to every part
    tempo: null,     // { bpm, text }     - applies to every part
    clef: null,      // clef name         - this part only
    barline: '',     // '' | dbl | end | rptstart | rptend | rptboth
    reh: '',         // rehearsal mark, e.g. "A"
    dir: '',         // free text above the bar, e.g. "rit."
    
    voices: voices || [makeVoice(1, [])],
  };
}

export function makePart({
  name = 'Piano',
  abbr = 'Pno.',
  clef = 'treble',
  sound = 'piano',
  groupId = null,
  // Semitones from written to sounding pitch. A B-flat clarinet is -2: the
  // player reads C and a B-flat comes out. Notation stays as written; only
  // playback shifts.
  transpose = 0,
  measures = 4,
} = {}) {
  return {
    id: newId('p'), name, abbr, clef, sound, groupId, transpose,
    measures: Array.from({ length: measures }, () => makeMeasure()),
  };
}

export function makeScore({ title = 'Untitled', composer = '', parts = null, groups = null } = {}) {
  return {
    id: newId('s'),
    title,
    composer,
    scoreDef: { meterCount: 4, meterUnit: 4, keySig: 0, tempo: 96 },
    groups: groups || [],
    parts: parts || [makePart({})],
  };
}

// Parts that sit next to each other and share a group are braced or bracketed
// together. Returns runs in score order, so the engraver can nest them.
export function staffRuns(score) {
  const runs = [];
  for (const part of score.parts) {
    const last = runs[runs.length - 1];
    if (last && last.groupId && last.groupId === part.groupId) {
      last.parts.push(part);
    } else {
      runs.push({ groupId: part.groupId || null, parts: [part] });
    }
  }
  return runs.map((run) => ({
    ...run,
    group: run.groupId ? (score.groups || []).find((g) => g.id === run.groupId) || null : null,
  }));
}

// How many bars the score has, taken from the longest part.
export function measureCount(score) {
  return Math.max(1, ...score.parts.map((p) => p.measures.length));
}

// A new part has to start with the same number of bars as everything else,
// or the staves come out ragged.
export function makePartLike(score, options = {}) {
  return makePart({ ...options, measures: measureCount(score) });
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
  const t = el.tuplet;
  // Three in the time of two: each note is numbase/num of its written value.
  const ratio = t ? { normal: t.numbase, actual: t.num } : null;
  return durationToRational(el.dur, el.dots, ratio);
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

// The key signature in force at a bar, following any mid-score change.
export function keySigAt(score, part, mi) {
  let fifths = score.scoreDef.keySig;
  for (let i = 0; i <= mi && i < part.measures.length; i++) {
    const m = part.measures[i];
    if (m.keySig !== null && m.keySig !== undefined) fifths = m.keySig;
  }
  return fifths;
}

// The tempo in force at a bar.
export function tempoAt(score, part, mi) {
  let bpm = score.scoreDef.tempo;
  for (let i = 0; i <= mi && i < part.measures.length; i++) {
    const m = part.measures[i];
    if (m.tempo && m.tempo.bpm) bpm = m.tempo.bpm;
  }
  return bpm;
}

// The clef in force at a bar, for this part.
export function clefAt(part, mi) {
  let clef = part.clef;
  for (let i = 0; i <= mi && i < part.measures.length; i++) {
    if (part.measures[i].clef) clef = part.measures[i].clef;
  }
  return clef;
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

// --- capacity -------------------------------------------------------------

export function barCapacity(score, part, mi) {
  const { count, unit } = meterAt(score, part, mi);
  return meterToRational(count, unit);
}

/// How much of a bar is still unwritten, in one voice.
export function roomInBar(score, part, mi, vi) {
  const measure = part.measures[mi];
  if (!measure) return Rational.zero();
  const voice = measure.voices[vi];
  // A voice nobody has written in yet is an empty voice, not a full one -
  // otherwise a second voice could never spill into the next bar.
  if (!voice) return barCapacity(score, part, mi);
  const room = barCapacity(score, part, mi).sub(voiceDuration(voice));
  return room.num > 0 ? room : Rational.zero();
}

/// The first bar from `mi` onward with room for `needed`, or -1 if the score
/// runs out. Used to spill writing into the next bar rather than overfilling
/// this one.
export function findBarWithRoom(score, part, mi, vi, needed) {
  for (let i = Math.max(0, mi); i < part.measures.length; i++) {
    if (roomInBar(score, part, i, vi).gte(needed)) return i;
  }
  return -1;
}

/// The longest note value not exceeding `room`, as a plain written duration.
/// Returns null when even a sixty-fourth will not fit.
export function largestThatFits(room, dots = 0) {
  for (const dur of [1, 2, 4, 8, 16, 32, 64]) {
    if (durationToRational(dur, dots).lte(room)) return { dur, dots };
  }
  for (const dur of [1, 2, 4, 8, 16, 32, 64]) {
    if (durationToRational(dur, 0).lte(room)) return { dur, dots: 0 };
  }
  return null;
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
