// Synthetic handwriting for training the symbol classifier.
//
// Why synthetic: the public handwritten-notation corpora are either
// non-commercial (MUSCIMA++, CVC-MUSCIMA) or carry no stated licence at all
// (HOMUS). Strokes generated here are ours, so the trained weights can ship
// with the app under any terms. The same training script accepts real stroke
// data later - see tools/train.mjs.

import { CLASSES } from '../public/js/ink/features.js';

// --- randomness ------------------------------------------------------------

let seed = 12345;
function rnd() {
  // Deterministic, so a rebuild of the model is reproducible.
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
const between = (lo, hi) => lo + rnd() * (hi - lo);
const pick = (list) => list[Math.floor(rnd() * list.length)];

/// Smooth low-frequency wobble, which is what a hand does - per-point noise
/// looks like static and trains the model on the wrong thing.
function wobbler(amount) {
  const a1 = between(0, Math.PI * 2); const a2 = between(0, Math.PI * 2);
  const f1 = between(0.6, 1.8); const f2 = between(1.5, 3.5);
  return (t) => amount * (Math.sin(a1 + t * f1 * Math.PI * 2) * 0.6
                        + Math.sin(a2 + t * f2 * Math.PI * 2) * 0.4);
}

function sample(fn, n, wobble) {
  const wx = wobbler(wobble); const wy = wobbler(wobble);
  const points = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = fn(t);
    points.push({ x: p.x + wx(t), y: p.y + wy(t) });
  }
  return points;
}

const lineFn = (x1, y1, x2, y2) => (t) => ({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });

function ellipseFn(cx, cy, rx, ry, tiltDeg, turns = 1, startT = 0) {
  const tilt = (tiltDeg * Math.PI) / 180;
  const cos = Math.cos(tilt); const sin = Math.sin(tilt);
  return (t) => {
    const a = (startT + t * turns) * Math.PI * 2;
    const x = rx * Math.cos(a); const y = ry * Math.sin(a);
    return { x: cx + x * cos - y * sin, y: cy + x * sin + y * cos };
  };
}

const density = (len) => Math.max(6, Math.round(len / between(1.6, 3.2)));

// --- the symbols -----------------------------------------------------------
// Drawn around the origin at a nominal staff-space size of 10 units.

const SPACE = 10;

const BUILDERS = {
  'notehead-filled': () => {
    const rx = between(0.9, 1.25) * SPACE * 0.62;
    const ry = rx * between(0.68, 0.84);
    // Filled heads get scribbled round two or three times.
    const turns = pick([1.6, 2.1, 2.6, 3.0]);
    return [sample(ellipseFn(0, 0, rx, ry, between(-28, -12), turns), density(rx * 7 * turns), 0.5)];
  },

  'notehead-hollow': () => {
    const rx = between(0.95, 1.3) * SPACE * 0.62;
    const ry = rx * between(0.66, 0.82);
    return [sample(ellipseFn(0, 0, rx, ry, between(-28, -12), between(0.96, 1.08)), density(rx * 7), 0.55)];
  },

  stem: () => {
    const h = between(2.6, 4.4) * SPACE;
    const lean = between(-0.08, 0.08) * h;
    const up = rnd() < 0.5;
    return [sample(up ? lineFn(0, 0, lean, -h) : lineFn(0, 0, lean, h), density(h), 0.5)];
  },

  barline: () => {
    const h = between(4.2, 5.6) * SPACE;
    return [sample(lineFn(0, 0, between(-0.05, 0.05) * h, h), density(h), 0.45)];
  },

  flag: () => {
    const h = between(1.1, 1.7) * SPACE;
    const w = between(0.6, 0.95) * SPACE;
    return [sample((t) => ({
      x: w * Math.sin(t * 1.5),
      y: h * t + Math.sin(t * Math.PI) * h * 0.18,
    }), density(h * 1.4), 0.5)];
  },

  dot: () => {
    const r = between(0.1, 0.2) * SPACE;
    return [sample(ellipseFn(0, 0, r, r * between(0.85, 1.15), 0, between(1.0, 2.2)), between(5, 9) | 0, 0.25)];
  },

  sharp: () => {
    const h = between(1.7, 2.2) * SPACE;
    const w = between(0.62, 0.84) * SPACE;
    const slant = between(0.1, 0.22) * h;
    const strokes = [
      sample(lineFn(-w * 0.28, -h / 2 + slant * 0.4, -w * 0.28, h / 2 + slant * 0.4), density(h), 0.42),
      sample(lineFn(w * 0.28, -h / 2 - slant * 0.4, w * 0.28, h / 2 - slant * 0.4), density(h), 0.42),
      sample(lineFn(-w * 0.62, -h * 0.16, w * 0.62, -h * 0.16 - slant * 0.5), density(w * 1.4), 0.4),
      sample(lineFn(-w * 0.62, h * 0.26, w * 0.62, h * 0.26 - slant * 0.5), density(w * 1.4), 0.4),
    ];
    return rnd() < 0.18 ? strokes.slice(0, 3) : strokes;   // people drop a stroke
  },

  flat: () => {
    const h = between(2.0, 2.7) * SPACE;
    const w = between(0.5, 0.72) * SPACE;
    const stem = sample(lineFn(-w * 0.4, -h / 2, -w * 0.4, h / 2), density(h), 0.42);
    const loop = sample((t) => {
      const a = -Math.PI / 2 + t * Math.PI * 1.08;
      return { x: -w * 0.4 + Math.sin(a + Math.PI / 2) * w * 0.9, y: h * 0.06 + Math.cos(a) * h * 0.3 };
    }, density(h * 0.9), 0.45);
    // Often one continuous stroke.
    return rnd() < 0.45 ? [stem.concat(loop)] : [stem, loop];
  },

  natural: () => {
    const h = between(1.9, 2.5) * SPACE;
    const w = between(0.46, 0.64) * SPACE;
    return [
      sample(lineFn(-w / 2, -h / 2, -w / 2, h * 0.28), density(h * 0.8), 0.4),
      sample(lineFn(w / 2, -h * 0.28, w / 2, h / 2), density(h * 0.8), 0.4),
      sample(lineFn(-w / 2, -h * 0.1, w / 2, -h * 0.22), density(w), 0.38),
      sample(lineFn(-w / 2, h * 0.22, w / 2, h * 0.1), density(w), 0.38),
    ];
  },

  'rest-quarter': () => {
    const h = between(2.2, 3.0) * SPACE;
    const w = between(0.62, 0.9) * SPACE;
    // The classic zigzag, drawn in one go.
    return [sample((t) => {
      const y = -h / 2 + h * t;
      const phase = t * 3.1;
      const x = Math.sin(phase * Math.PI) * w * 0.5 * (1 - t * 0.25) + (t - 0.5) * w * 0.25;
      return { x, y };
    }, density(h * 1.9), 0.5)];
  },

  'rest-eighth': () => {
    const h = between(1.5, 2.1) * SPACE;
    const w = between(0.55, 0.8) * SPACE;
    const diagonal = sample(lineFn(w * 0.45, -h / 2, -w * 0.3, h / 2), density(h), 0.42);
    const hook = sample(ellipseFn(w * 0.2, -h * 0.34, w * 0.26, w * 0.22, 0, between(0.8, 1.4)), 10, 0.3);
    return rnd() < 0.5 ? [diagonal.concat(hook)] : [hook, diagonal];
  },

  'rest-bar': () => {
    const w = between(1.0, 1.5) * SPACE;
    const h = between(0.28, 0.46) * SPACE;
    // A short filled bar, scribbled flat.
    const passes = pick([2, 3, 4]);
    return [sample((t) => {
      const row = Math.min(passes - 1, Math.floor(t * passes));
      const local = (t * passes) % 1;
      const dir = row % 2 === 0 ? local : 1 - local;
      return { x: -w / 2 + w * dir, y: -h / 2 + (h * (row + 0.5)) / passes };
    }, density(w * passes), 0.3)];
  },

  tie: () => {
    const w = between(2.0, 4.0) * SPACE;
    const h = between(0.35, 0.75) * SPACE;
    const down = rnd() < 0.5 ? 1 : -1;
    return [sample((t) => ({
      x: -w / 2 + w * t,
      y: down * Math.sin(t * Math.PI) * h,
    }), density(w), 0.4)];
  },
};

/// One labelled example, randomly scaled and rotated a little, as if drawn
/// anywhere on the page at any size.
export function makeSample(className) {
  const build = BUILDERS[className];
  if (!build) throw new Error(`no builder for ${className}`);

  const strokes = build();
  const scale = between(0.6, 1.9);
  const rot = (between(-5, 5) * Math.PI) / 180;
  const cos = Math.cos(rot); const sin = Math.sin(rot);
  const ox = between(-400, 400); const oy = between(-400, 400);

  return strokes.map((stroke) => stroke.map((p) => {
    const x = p.x * scale; const y = p.y * scale;
    return { x: ox + x * cos - y * sin, y: oy + x * sin + y * cos };
  }));
}

export function makeDataset(perClass = 1200) {
  const samples = [];
  for (let c = 0; c < CLASSES.length; c++) {
    for (let i = 0; i < perClass; i++) {
      samples.push({ label: c, strokes: makeSample(CLASSES[c]) });
    }
  }
  return samples;
}

export function setSeed(value) { seed = value >>> 0; }
export { CLASSES };
