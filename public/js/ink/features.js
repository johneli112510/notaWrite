// Turning pen strokes into numbers a classifier can use.
//
// Every feature here is invariant to where the symbol was drawn and how big it
// is, because a notehead is a notehead whether it lands on the top line or three
// ledger lines below. Size and position are used later, for pitch - not here,
// for identity.
//
// This file is the single definition of the feature vector: the training tool
// imports it too, so the model can never be trained on a different set of
// numbers from the one it is asked about at runtime.

export const GRID = 4;                 // 4x4 occupancy map
export const DIRECTION_BINS = 8;       // segment angle histogram
export const FEATURE_COUNT = GRID * GRID + DIRECTION_BINS + 10;

export const CLASSES = [
  'notehead-filled',
  'notehead-hollow',
  'stem',
  'flag',
  'dot',
  'sharp',
  'flat',
  'natural',
  'rest-quarter',
  'rest-eighth',
  'rest-bar',
  'barline',
  'tie',
];

function boundsOf(strokes) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const p of stroke) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1, w: 1, h: 1 };
  return { minX, minY, maxX, maxY, w: Math.max(maxX - minX, 1e-6), h: Math.max(maxY - minY, 1e-6) };
}

function pathLength(stroke) {
  let total = 0;
  for (let i = 1; i < stroke.length; i++) {
    total += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
  }
  return total;
}

/// The feature vector for one candidate symbol.
export function featuresOf(strokes) {
  const live = strokes.filter((s) => s && s.length > 1);
  const out = new Float32Array(FEATURE_COUNT);
  if (!live.length) return out;

  const b = boundsOf(live);
  // Keep the aspect ratio: squashing a stem into a square would make it a dot.
  const scale = Math.max(b.w, b.h);
  const nx = (x) => (x - b.minX) / scale;
  const ny = (y) => (y - b.minY) / scale;
  const spanX = b.w / scale;
  const spanY = b.h / scale;

  // --- occupancy grid ------------------------------------------------------
  // Where the ink actually sits. This does most of the discriminating:
  // a sharp fills the middle, a barline fills one column, a dot one cell.
  const cells = new Float32Array(GRID * GRID);
  let samples = 0;
  for (const stroke of live) {
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1]; const c = stroke[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / (scale / 24)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const gx = Math.min(GRID - 1, Math.floor((nx(a.x + (c.x - a.x) * t) / (spanX || 1)) * GRID));
        const gy = Math.min(GRID - 1, Math.floor((ny(a.y + (c.y - a.y) * t) / (spanY || 1)) * GRID));
        cells[Math.max(0, gy) * GRID + Math.max(0, gx)] += 1;
        samples++;
      }
    }
  }
  for (let i = 0; i < cells.length; i++) out[i] = samples ? cells[i] / samples : 0;

  // --- direction histogram -------------------------------------------------
  // Which way the pen travelled, folded to 180 degrees: a stem drawn upward
  // and one drawn downward are the same shape.
  const dirs = new Float32Array(DIRECTION_BINS);
  let totalLen = 0;
  let turning = 0;
  let lastAngle = null;

  for (const stroke of live) {
    for (let i = 1; i < stroke.length; i++) {
      const dx = stroke[i].x - stroke[i - 1].x;
      const dy = stroke[i].y - stroke[i - 1].y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      totalLen += len;

      let angle = Math.atan2(dy, dx);
      if (angle < 0) angle += Math.PI;                       // fold to 0..pi
      const bin = Math.min(DIRECTION_BINS - 1, Math.floor((angle / Math.PI) * DIRECTION_BINS));
      dirs[bin] += len;

      const signed = Math.atan2(dy, dx);
      if (lastAngle !== null) {
        let delta = signed - lastAngle;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        while (delta < -Math.PI) delta += 2 * Math.PI;
        turning += Math.abs(delta);
      }
      lastAngle = signed;
    }
    lastAngle = null;                                        // strokes do not chain
  }
  const dirBase = GRID * GRID;
  for (let i = 0; i < DIRECTION_BINS; i++) out[dirBase + i] = totalLen ? dirs[i] / totalLen : 0;

  // --- scalars -------------------------------------------------------------
  const first = live[0];
  const longest = live.reduce((best, s) => (pathLength(s) > pathLength(best) ? s : best), live[0]);
  const longestLen = Math.max(pathLength(longest), 1e-6);
  const gap = Math.hypot(
    longest[longest.length - 1].x - longest[0].x,
    longest[longest.length - 1].y - longest[0].y,
  );

  let cx = 0; let cy = 0; let count = 0;
  for (const stroke of live) {
    for (const p of stroke) { cx += nx(p.x); cy += ny(p.y); count++; }
  }
  cx /= Math.max(1, count); cy /= Math.max(1, count);

  const filledCells = cells.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
  const base = dirBase + DIRECTION_BINS;

  out[base + 0] = Math.min(1, b.w / b.h / 4);                     // wide vs tall
  out[base + 1] = Math.min(1, b.h / b.w / 4);                     // tall vs wide
  out[base + 2] = Math.min(1, live.length / 5);                   // how many strokes
  out[base + 3] = Math.min(1, totalLen / (scale * 4));            // ink relative to size
  out[base + 4] = Math.min(1, gap / longestLen);                  // open vs closed
  out[base + 5] = Math.min(1, turning / (2 * Math.PI * 2));       // how much it curls
  out[base + 6] = filledCells / (GRID * GRID);                    // how much it fills
  out[base + 7] = cx / Math.max(spanX, 1e-6);                     // centre of ink, x
  out[base + 8] = cy / Math.max(spanY, 1e-6);                     // centre of ink, y
  out[base + 9] = Math.min(1, samples ? (samples / cells.length) / 40 : 0); // ink density

  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = 0;
  void first;
  return out;
}

export { boundsOf, pathLength };
