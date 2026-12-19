// Turns a group of pen strokes into an edit.
//
// The classifier only answers *what symbol*. Everything else - which staff,
// which pitch, which bar, how long the note is, whether a vertical line is a
// stem or a barline - comes from geometry and from the score itself. That
// division is deliberate: position is exact, and asking a network to guess
// what we can measure only adds error.

import {personalMatch} from './personal.js';
import { classify, isLoaded } from './classify.js';
import { boundsOf, pathLength } from './features.js';
import { staffGeometry, toStaffSpace } from '../render/engraver.js';
import {
  clefAt, findMeasure, fromDiatonicIndex, measureFill, elementDuration, meterAt,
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

/// A scribble is a stroke that doubles back on itself several times inside a
/// shallow band - the universal "take that away" gesture. Scoring it on
/// reversals rather than on shape keeps it clear of anything in the alphabet:
/// no notehead, stem, rest or accidental changes direction this often.
function isScribble(local) {
  const points = local[0];
  if (!points || points.length < 8) return false;

  let reversals = 0;
  let direction = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    if (Math.abs(dx) < 0.6) continue;
    const next = dx > 0 ? 1 : -1;
    if (direction && next !== direction) reversals++;
    direction = next;
  }

  const b = boundsOf(local);
  const width = b.maxX - b.minX;
  const height = b.maxY - b.minY;
  return reversals >= 4 && width > 0 && width >= height * 0.7;
}

/// Every note, rest and chord the scribble passed over. Done against what is
/// actually drawn, so it matches what the user saw themselves cross out.
function elementsUnder(container, strokes) {
  const b = boundsOf(strokes);
  const hits = [];
  container.querySelectorAll('g.note, g.rest, g.chord').forEach((node) => {
    if (!node.dataset.id) return;
    // A note inside a chord would delete twice over; the chord is the element.
    if (node.classList.contains('note') && node.closest('g.chord')) return;
    const r = node.getBoundingClientRect();
    const overlaps = r.right >= b.minX && r.left <= b.maxX
      && r.bottom >= b.minY && r.top <= b.maxY;
    if (overlaps) hits.push(node.dataset.id);
  });
  return hits;
}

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

// A loop and a straight stem may be written without lifting the pen.
// Try either end. Require a return to the loop start and a narrow tail.
function splitJoinedNote(stroke, gap) {
  if (stroke.length < 8 || boundsOf([stroke]).h < 2*gap) return [stroke];
  for (const pts of [stroke, [...stroke].reverse()]) {
    const a = pts[0], z = pts.at(-1);
    let minX = z.x, maxX = z.x;
    for (let i = pts.length-2; i >= 6; i--) {
      const p = pts[i];
      minX = Math.min(minX,p.x);
      maxX = Math.max(maxX,p.x);
      if (maxX-minX > 0.48*gap) break;
      if (Math.abs(z.y-p.y) < 1.6*gap || Math.hypot(p.x-a.x,p.y-a.y) > 0.42*gap) continue;
      const loop = pts.slice(0,i+1);
      const {w,h} = boundsOf([loop]);
      if (w < gap*0.48 || w > gap*2 || h < gap*0.38 || h > gap*1.7) continue;
      if (pathLength(loop) > 1.15*(w+h)) return [loop,pts.slice(i)];
    }
  }
  return [stroke];
}

/// What the strokes add up to, before the score gets a say.
function readGroup(strokes, geo) {
  const perStroke = strokes.flatMap(s => splitJoinedNote(s,geo.gap)).map((stroke) => {
    const guesses = classify([stroke]);
    const b = boundsOf([stroke]);
    return { stroke, guesses, top: guesses[0], bounds: b };
  });

  // The whole group together, for symbols drawn in several strokes.
  const whole = classify(strokes);

  // A vertical line is a stem or a barline, and only the staff can say which:
  // a barline spans the staff, a stem hangs off a notehead.
  for (const item of perStroke) {
    const {w,h} = item.bounds;
    const gap = geo.gap;
    // Normalisation loses physical size. Use it to disambiguate loops,
    // dots and nearly straight pen strokes at any rendering scale.
    if (w < gap*0.43 && h < gap*0.43) { item.resolved = 'dot'; continue; }
    if (w >= gap*0.48 && w <= gap*2.2 && h >= gap*0.38 && h <= gap*1.85 &&
        w/h >= 0.55 && w/h <= 2.8) {
      const length = pathLength(item.stroke);
      const start = item.stroke[0], end = item.stroke.at(-1);
      const perimeter = Math.PI * (w+h)/2;
      if (length > perimeter*1.32 || (length > perimeter*0.68 &&
          Math.hypot(end.x-start.x,end.y-start.y) < Math.max(w,h)*0.52)) {
        item.resolved = length > perimeter*1.32 ? 'notehead-filled' : 'notehead-hollow';
        continue;
      }
    }
    const label = h > gap*1.4 && w/h < 0.18 ? 'stem' : item.top?.label;
    if (label !== 'stem' && label !== 'barline') continue;
    const spaces = item.bounds.h / (geo.gap || 1);
    const spansStaff = item.bounds.minY <= geo.topY + geo.gap * 0.6
      && item.bounds.maxY >= geo.bottomY - geo.gap * 0.6;
    item.resolved = (spaces >= 3.6 && spansStaff) ? 'barline' : 'stem';
  }

  for (const item of perStroke) {
    if (!item.resolved) item.resolved = item.top ? item.top.label : null;
  }

  // Short curved strokes leaving the free end of a stem are flags.
  const stem = perStroke.find(i => ['stem','barline'].includes(i.resolved));
  const head = perStroke.find(i => NOTEHEADS.has(i.resolved));
  if (stem && head) {
    const b = stem.bounds, gap = geo.gap;
    const up = (head.bounds.minY+head.bounds.maxY) > b.minY+b.maxY;
    const end = up ? b.minY : b.maxY;
    for (const i of perStroke) {
      if (i === head || i === stem || NOTEHEADS.has(i.resolved)) continue;
      const f = i.bounds;
      if (f.w > gap*0.3 && f.w < gap*1.75 && f.h > gap*0.48 && f.h < gap*2.4 &&
          Math.abs(f.minX-b.minX) < gap*0.5 &&
          Math.abs((up ? f.minY : f.maxY)-end) < gap*0.85) i.resolved = 'flag';
    }
  }

  const labels = perStroke.map((i) => i.resolved);
  const heads = perStroke.filter((i) => NOTEHEADS.has(i.resolved));
  const stems = labels.filter((l) => l === 'stem' || (heads.length && l === 'barline')).length;
  const flags = labels.filter((l) => l === 'flag').length;

  return { perStroke, whole, labels, heads, stems, flags };
}

/// Note value from what was actually drawn: a hollow head with no stem is a
/// semibreve, a filled head with a stem and two flags is a semiquaver.
function durationFrom(read) {
  const head = read.heads[0];
  if (!head) return 4;

  const hollow = head.resolved === 'notehead-hollow';
  if (hollow) return read.stems > 0 ? 2 : 1;
  if (read.stems === 0) return 4;
  if (read.flags <= 0) return 4;
  return Math.min(64, 4 * Math.pow(2, read.flags));
}

/// If the reading overflows the bar but a neighbouring note value fits it
/// exactly, the neighbour was almost certainly what was meant. This repairs
/// a missed flag or a stray one without any extra training data.
function fitToBar(score, part, mi, vi, dur, dots) {
  const { count, unit } = meterAt(score, part, mi);
  const capacity = new Rational(count, unit);
  const voice = part.measures[mi].voices[vi] || {id:"",elements:[]};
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
  /// Split a set of strokes into the symbols they make up, so a whole phrase
  /// can be written in one go and converted on a single pause. Strokes are
  /// grouped by how close they are: a notehead, its stem and its flag sit side
  /// by side and share vertical space, while two notes are a staff space or
  /// more apart.
  ///
  /// Groups come back left to right, which matters: each one is read against
  /// the score as the ones before it left it, so the notes land in order.
  groupStrokes(strokes) {
    const container = this.editor.container;

    // One staff space, in the same screen pixels the strokes were captured in.
    // Every staff on the page is drawn at the same scale, so any of them will
    // do - and taking it from the geometry rather than from a bounding box
    // keeps the staff's own invisible tap targets out of the measurement.
    let gap = Infinity;
    const anyStaff = container.querySelector('g.staff');
    if (anyStaff) {
      const geo = staffGeometry(anyStaff);
      const ctm = anyStaff.getScreenCTM && anyStaff.getScreenCTM();
      if (geo && geo.gap && ctm) gap = geo.gap * (Math.abs(ctm.a) || 1);
    }
    if (!isFinite(gap) || gap <= 0) return [strokes];

    const items = strokes
      .map((stroke) => ({ stroke, b: boundsOf([stroke]) }))
      .sort((a, b) => a.b.minX - b.b.minX);

    // Strokes belong to the same symbol when they are side by side AND share
    // vertical space. Grouping on x alone would merge a note on one staff with
    // a note directly below it on another; grouping by which staff element
    // each stroke lands on splits a note from its own stem when the stem
    // crosses into the next bar's staff, which happens whenever something is
    // written near a barline.
    const groups = [];
    let run = null;
    for (const { stroke, b } of items) {
      const nearInX = run && b.minX <= run.maxX + gap * 0.55;
      // Strokes sitting in the same column are parts of one symbol: a chord's
      // noteheads span several staff spaces but share a stem, so they get a
      // taller allowance than two symbols standing side by side. Staves are
      // further apart than this, so a note below on another staff stays out.
      const overlapX = run ? Math.min(b.maxX, run.maxX) - Math.max(b.minX, run.minX) : 0;
      const narrower = run
        ? Math.min(b.maxX - b.minX, run.maxX - run.minX) : 0;
      const stacked = overlapX >= Math.max(1, narrower * 0.5);
      const reach = stacked ? gap * 5 : gap;
      const nearInY = run && b.minY <= run.maxY + reach && b.maxY >= run.minY - reach;
      if (nearInX && nearInY) {
        run.strokes.push(stroke);
        run.maxX = Math.max(run.maxX, b.maxX);
        run.minY = Math.min(run.minY, b.minY);
        run.maxY = Math.max(run.maxY, b.maxY);
      } else {
        if (run) groups.push(run);
        run = { strokes: [stroke], minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY };
      }
    }
    if (run) groups.push(run);

    groups.sort((a, b) => a.minX - b.minX);
    return groups.map((g) => g.strokes);
  }

  read(strokes, override={}) {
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
    if (editor.activeVoice > part.measures[mi].voices.length)
      return {kind:'miss',reason:'Add the previous voice first'};
    const vi = editor.activeVoice;
    const voice = part.measures[mi].voices[vi] || {id:"",elements:[]};

    // --- scribble out to delete ------------------------------------------
    if (strokes.length === 1 && boundsOf(local).w > 2.25 * geo.gap && isScribble(local)) {
      const ids = elementsUnder(container, strokes);
      if (ids.length) return { kind: 'erase', ids };
      return { kind: 'miss', reason: 'nothing to erase there' };
    }

    const read = readGroup(local, geo);
    const lb = boundsOf(local);
    const x = (lb.minX + lb.maxX) / 2;

    const gap=geo.gap, w=lb.w/gap, h=lb.h/gap;
    const centre=(lb.maxY+lb.minY)/2;
    const here={part,mi,vi,index:indexForX(staffEl,voice,x)};
    if(override.fallback) return {...here,kind:'note',dur:4,dots:0,
      ...pitchAt(centre,geo,clefAt(part,mi)),accid:null};
    const rest=(dur)=>({...here,kind:'rest',dur,dots:0});
    const mark=(accid)=>{
      const target=nearestElement(staffEl,editor.score,part,mi,vi,x+gap*1.25,gap*2.5);
      return {kind:'accidental',accid,targetId:target && target.centre>x &&
        target.element.kind==='note'?target.element.id:null};
    };
    if(override.accid) return mark(override.accid);
    const personal=personalMatch(local,gap);
    if(personal)return {...here,kind:'note',dur:personal.dur,dots:0,
      ...pitchAt(personal.y,geo,clefAt(part,mi)),accid:editor.armed.accid||null,personal:true};
    if(override.personalOnly)return null;
    if(local.length===1){
      const points=local[0], start=points[0], end=points.at(-1);
      // A short shaded block sits on the middle line or hangs below line four.
      if(w>.72 && w<2 && h<.58 && w>h*2 && pathLength(points)>lb.w*1.65) {
        const y=(centre-geo.topY)/gap;
        if(y>.8 && y<2.15) return rest(y<1.5?1:2);
      }
      if(h>1.8 && h<3.6 && w>.35 && w<1.6 && Math.abs(end.y-start.y)>.68*lb.h) {
        const oriented=start.y<end.y?points:[...points].reverse();
        const spine=oriented.filter(p=>p.y<lb.minY+lb.h*.43);
        if(spine.length>1 && boundsOf([spine]).w<lb.w*.28 && oriented[0].x<lb.minX+.32*lb.w &&
            oriented.at(-1).x<lb.minX+.42*lb.w && pathLength(points)>lb.h*1.32) return mark('f');
        // Count substantial changes of direction, ignoring sampling noise.
        let last=oriented[0].x, dir=0, turns=0;
        for(const pt of oriented) {
          if(Math.abs(pt.x-last)<.2*gap)continue;
          const next=Math.sign(pt.x-last);
          if(dir && dir!==next)turns++;
          dir=next;last=pt.x;
        }
        if(turns>=2 && turns<=5 && spine.length && boundsOf([spine]).w>lb.w*.32) return rest(4);
      }
    }
    if(local.length===2){
      const [small,long]=[...local].sort((a,b)=>boundsOf([a]).h-boundsOf([b]).h);
      const hook=boundsOf([small]),tail=boundsOf([long]);
      const top=long[0].y<long.at(-1).y?long[0]:long.at(-1);
      const bottom=top===long[0]?long.at(-1):long[0];
      if(tail.h>gap*1.15 && tail.h<gap*2.65 && top.x-bottom.x>gap*.28 &&
        hook.h<gap*.83 && hook.w<gap*.95 && Math.abs(hook.minY-tail.minY)<gap*.55 &&
        Math.abs(hook.maxX-top.x)<gap*.5 && pathLength(small)>hook.w*1.5) return rest(8);
    }
    if(read.whole[0]?.label==='rest-eighth' && read.whole[0].score>.87 && h>1.3 && h<2.4 && w<1.2)
      return rest(8);

    // --- barline ----------------------------------------------------------
    if (read.labels.includes('barline') && !read.heads.length) {
      return { kind: 'barline', part, mi, confidence: read.whole[0].score };
    }

    // --- chord ------------------------------------------------------------
    // Two or more noteheads in one group, which the grouping only puts
    // together when they share a column, is a chord on one stem.
    if (read.heads.length >= 2) {
      const seen = new Set();
      const notes = [];
      for (const head of read.heads) {
        const hb = head.bounds;
        const { pname, oct } = pitchAt((hb.minY + hb.maxY) / 2, geo, clefAt(part, mi));
        const key = `${pname}${oct}`;
        if (seen.has(key)) continue;   // two strokes over one notehead
        seen.add(key);
        notes.push({ pname, oct, accid: editor.armed.accid || null });
      }

      if (notes.length >= 2) {
        const rawDur = durationFrom(read);
        const dots = read.labels.includes('dot') ? 1 : 0;
        const fitted = fitToBar(editor.score, part, mi, vi, rawDur, dots);
        const centre = read.heads.reduce(
          (sum, h) => sum + (h.bounds.minX + h.bounds.maxX) / 2, 0,
        ) / read.heads.length;

        return {
          kind: 'chord',
          part, mi, vi,
          index: indexForX(staffEl, voice, centre),
          notes,
          dur: fitted.dur,
          dots: fitted.dots,
          corrected: fitted.corrected,
          confidence: read.heads[0].top ? read.heads[0].top.score : 0,
        };
      }
    }

    // --- note -------------------------------------------------------------
    if (read.heads.length) {
      const head = read.heads[0];
      const hb = head.bounds;
      const { pname, oct } = pitchAt((hb.minY + hb.maxY) / 2, geo, clefAt(part, mi));

      const rawDur = durationFrom(read);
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
    if (accidLabel) return mark(ACCIDENTALS[accidLabel]);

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
