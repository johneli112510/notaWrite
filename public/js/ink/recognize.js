// Turns a group of pen strokes into an edit.
//
// The classifier only answers *what symbol*. Everything else - which staff,
// which pitch, which bar, how long the note is, whether a vertical line is a
// stem or a barline - comes from geometry and from the score itself. That
// division is deliberate: position is exact, and asking a network to guess
// what we can measure only adds error.

import { classify, isLoaded } from './classify.js';
import { boundsOf } from './features.js';
import { staffGeometry, toStaffSpace } from '../render/engraver.js';
import {
  findMeasure, fromDiatonicIndex, measureFill, elementDuration, meterAt,
} from '../model/score.js';
import { Rational, durationToRational } from '../model/rational.js';

const CLEF_BOTTOM = { treble: 30, treble8vb: 30, bass: 18, alto: 24, tenor: 22, percussion: 24 };
const MIN_INDEX = 14;
const MAX_INDEX = 49;

const NOTEHEADS = new Set(['notehead-filled', 'notehead-hollow']);
const ACCIDENTALS = { sharp: 's', flat: 'f', natural: 'n' };
const RESTS = { 'rest-quarter': 4, 'rest-eighth': 8, 'rest-bar': 2 };

/// The staff a group of strokes was drawn on, found by geometry rather than
/// hit testing - the ink canvas sits on top and would swallow the hits.
export function staffUnder(container, clientX, clientY) {
  let best = null;
  for (const staffEl of container.querySelectorAll('g.staff')) {
    const box = staffEl.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;

    const withinX = clientX >= box.left - 8 && clientX <= box.right + 8;
    // Generous vertically so ledger-line writing still finds its staff.
    const pad = box.height * 0.9;
    const withinY = clientY >= box.top - pad && clientY <= box.bottom + pad;
    if (!withinX || !withinY) continue;

    const centre = box.top + box.height / 2;
    const distance = Math.abs(clientY - centre);
    if (!best || distance < best.distance) best = { staffEl, distance, box };
  }
  return best ? best.staffEl : null;
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/// Strokes arrive in page coordinates; the staff thinks in its own.
function toStaff(staffEl, strokes) {
  return strokes
    .map((stroke) => stroke
      .map((p) => toStaffSpace(staffEl, p.x, p.y))
      .filter(Boolean))
    .filter((s) => s.length > 1);
}

function pitchAt(y, geo, clef) {
  const base = CLEF_BOTTOM[clef] ?? CLEF_BOTTOM.treble;
  const steps = Math.round((geo.bottomY - y) / geo.halfStep);
  return fromDiatonicIndex(clamp(base + steps, MIN_INDEX, MAX_INDEX));
}

/// Where in the voice a symbol drawn at this x belongs.
function indexForX(staffEl, voice, x) {
  const layerEl = staffEl.querySelector(`g.layer[data-id="${cssEscape(voice.id)}"]`);
  if (!layerEl) return voice.elements.length;
  for (let i = 0; i < voice.elements.length; i++) {
    const el = layerEl.querySelector(`[data-id="${cssEscape(voice.elements[i].id)}"]`);
    if (!el) continue;
    let box;
    try { box = el.getBBox(); } catch (_) { continue; }
    if (x < box.x + box.width / 2) return i;
  }
  return voice.elements.length;
}

function cssEscape(value) {
  if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}

/// The element nearest a point on this staff, for attaching accidentals,
/// dots and ties to something already written.
function nearestElement(staffEl, score, part, mi, vi, x, maxDistance = Infinity) {
  const voice = part.measures[mi] && part.measures[mi].voices[vi];
  if (!voice) return null;
  const layerEl = staffEl.querySelector(`g.layer[data-id="${cssEscape(voice.id)}"]`);
  if (!layerEl) return null;

  let best = null;
  for (let i = 0; i < voice.elements.length; i++) {
    const el = layerEl.querySelector(`[data-id="${cssEscape(voice.elements[i].id)}"]`);
    if (!el) continue;
    let box;
    try { box = el.getBBox(); } catch (_) { continue; }
    const centre = box.x + box.width / 2;
    const distance = Math.abs(centre - x);
    if (distance > maxDistance) continue;
    if (!best || distance < best.distance) {
      best = { element: voice.elements[i], index: i, distance, centre };
    }
  }
  return best;
}

// --- reading a group -------------------------------------------------------

/// What the strokes add up to, before the score gets a say.
function readGroup(strokes, geo) {
  const perStroke = strokes.map((stroke) => {
    const guesses = classify([stroke]);
    const b = boundsOf([stroke]);
    return { stroke, guesses, top: guesses[0], bounds: b };
  });

  // The whole group together, for symbols drawn in several strokes.
  const whole = classify(strokes);

  // A vertical line is a stem or a barline, and only the staff can say which:
  // a barline spans the staff, a stem hangs off a notehead.
  for (const item of perStroke) {
    const label = item.top && item.top.label;
    if (label !== 'stem' && label !== 'barline') continue;
    const spaces = item.bounds.h / (geo.gap || 1);
    const spansStaff = item.bounds.minY <= geo.topY + geo.gap * 0.6
      && item.bounds.maxY >= geo.bottomY - geo.gap * 0.6;
    item.resolved = (spaces >= 3.6 && spansStaff) ? 'barline' : 'stem';
  }

  for (const item of perStroke) {
    if (!item.resolved) item.resolved = item.top ? item.top.label : null;
  }

  const labels = perStroke.map((i) => i.resolved);
  const heads = perStroke.filter((i) => NOTEHEADS.has(i.resolved));
  const stems = labels.filter((l) => l === 'stem').length;
  const flags = labels.filter((l) => l === 'flag').length;

  return { perStroke, whole, labels, heads, stems, flags };
}

/// Note value from what was actually drawn: a hollow head with no stem is a
/// semibreve, a filled head with a stem and two flags is a semiquaver.
function durationFrom(read, fallbackDur) {
  const head = read.heads[0];
  if (!head) return fallbackDur;

  const hollow = head.resolved === 'notehead-hollow';
  if (hollow) return read.stems > 0 ? 2 : 1;
  if (read.stems === 0) return fallbackDur;
  if (read.flags <= 0) return 4;
  return Math.min(64, 4 * Math.pow(2, read.flags));
}

/// If the reading overflows the bar but a neighbouring note value fits it
/// exactly, the neighbour was almost certainly what was meant. This repairs
/// a missed flag or a stray one without any extra training data.
function fitToBar(score, part, mi, vi, dur, dots) {
  const { count, unit } = meterAt(score, part, mi);
  const capacity = new Rational(count, unit);
  const voice = part.measures[mi].voices[vi];
  const used = voice.elements.reduce((acc, el) => acc.add(elementDuration(el)), Rational.zero());
  const room = capacity.sub(used);
  if (room.num <= 0) return { dur, dots, corrected: false };

  const proposed = durationToRational(dur, dots);
  if (proposed.lte(room)) return { dur, dots, corrected: false };

  for (const candidate of [dur * 2, dur * 4, dur / 2]) {
    if (candidate < 1 || candidate > 64) continue;
    if (!Number.isInteger(candidate)) continue;
    const value = durationToRational(candidate, 0);
    if (value.eq(room)) return { dur: candidate, dots: 0, corrected: true };
  }
  for (const candidate of [dur * 2, dur * 4]) {
    if (candidate > 64) continue;
    if (durationToRational(candidate, dots).lte(room)) {
      return { dur: candidate, dots, corrected: true };
    }
  }
  return { dur, dots, corrected: false };
}

// --- the entry point -------------------------------------------------------

export class Recognizer {
  constructor(editor) { this.editor = editor; }

  get ready() { return isLoaded(); }

  /// Reads one group of strokes and returns an intent describing the edit,
  /// or null when nothing could be made of it.
  read(strokes) {
    if (!isLoaded() || !strokes.length) return null;

    const editor = this.editor;
    const container = editor.container;
    const b = boundsOf(strokes);
    const centreX = (b.minX + b.maxX) / 2;
    const centreY = (b.minY + b.maxY) / 2;

    const staffEl = staffUnder(container, centreX, centreY);
    if (!staffEl) return { kind: 'miss', reason: 'no staff there' };

    const staffId = (staffEl.dataset.id || '').replace(/-s\d+$/, '');
    const found = findMeasure(editor.score, staffId);
    if (!found) return { kind: 'miss', reason: 'no bar there' };

    const geo = staffGeometry(staffEl);
    const local = toStaff(staffEl, strokes);
    if (!geo || !local.length) return { kind: 'miss', reason: 'stroke too short' };

    const { part, mi } = found;
    const vi = Math.min(editor.activeVoice, part.measures[mi].voices.length - 1);
    const voice = part.measures[mi].voices[vi];

    const read = readGroup(local, geo);
    const lb = boundsOf(local);
    const x = (lb.minX + lb.maxX) / 2;

    // --- barline ----------------------------------------------------------
    if (read.labels.includes('barline') && !read.heads.length) {
      return { kind: 'barline', part, mi, confidence: read.whole[0].score };
    }

    // --- note -------------------------------------------------------------
    if (read.heads.length) {
      const head = read.heads[0];
      const hb = head.bounds;
      const { pname, oct } = pitchAt((hb.minY + hb.maxY) / 2, geo, part.clef);

      const rawDur = durationFrom(read, editor.armed.dur);
      const dots = read.labels.filter((l) => l === 'dot').length > 0 ? 1 : 0;
      const fitted = fitToBar(editor.score, part, mi, vi, rawDur, dots);

      return {
        kind: 'note',
        part, mi, vi,
        index: indexForX(staffEl, voice, (hb.minX + hb.maxX) / 2),
        pname, oct,
        dur: fitted.dur,
        dots: fitted.dots,
        corrected: fitted.corrected,
        accid: editor.armed.accid || null,
        confidence: head.top ? head.top.score : 0,
        alternatives: head.guesses.slice(0, 4).map((g) => g.label),
      };
    }

    // --- rest -------------------------------------------------------------
    const restLabel = read.labels.find((l) => l in RESTS);
    if (restLabel) {
      const dur = RESTS[restLabel];
      const fitted = fitToBar(editor.score, part, mi, vi, dur, 0);
      return {
        kind: 'rest',
        part, mi, vi,
        index: indexForX(staffEl, voice, x),
        dur: fitted.dur, dots: fitted.dots, corrected: fitted.corrected,
        confidence: read.whole[0].score,
      };
    }

    // --- accidental -------------------------------------------------------
    const accidLabel = read.labels.find((l) => l in ACCIDENTALS);
    if (accidLabel) {
      // An accidental sits just left of its note, so look to the right of
      // where it was drawn.
      const target = nearestElement(staffEl, editor.score, part, mi, vi, x + geo.gap * 1.6, geo.gap * 5);
      return {
        kind: 'accidental',
        accid: ACCIDENTALS[accidLabel],
        targetId: target && target.element.kind !== 'rest' ? target.element.id : null,
        confidence: read.whole[0].score,
      };
    }

    // --- dot --------------------------------------------------------------
    if (read.labels.includes('dot')) {
      const target = nearestElement(staffEl, editor.score, part, mi, vi, x - geo.gap * 1.2, geo.gap * 4);
      if (target) return { kind: 'dot', targetId: target.element.id, confidence: read.whole[0].score };
      return { kind: 'miss', reason: 'nothing to dot' };
    }

    // --- tie --------------------------------------------------------------
    if (read.labels.includes('tie')) {
      const target = nearestElement(staffEl, editor.score, part, mi, vi, lb.minX, geo.gap * 6);
      if (target) return { kind: 'tie', targetId: target.element.id, confidence: read.whole[0].score };
      return { kind: 'miss', reason: 'nothing to tie' };
    }

    // A lone stem with no head is usually the first half of a note still
    // being drawn, so it is quietly ignored rather than reported as a failure.
    if (read.labels.every((l) => l === 'stem' || l === 'flag')) {
      return { kind: 'pending' };
    }

    return { kind: 'miss', reason: 'not recognised', guesses: read.whole.slice(0, 3) };
  }
}

export { fitToBar, durationFrom };
