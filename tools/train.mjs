// Trains the symbol classifier and writes public/js/ink/model.json.
//
//   node tools/train.mjs [--per-class 1400] [--epochs 60]
//
// Deliberately small: a two-layer network over 34 handcrafted features, a few
// kilobytes of weights, no runtime dependency. It runs on device in under a
// millisecond, which is what keeps recognition inside the latency budget.
//
// To train on real strokes instead, replace loadDataset() with a reader for
// your own corpus - the features and the output format do not change.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { featuresOf, FEATURE_COUNT, CLASSES } from '../public/js/ink/features.js';
import { makeDataset, setSeed } from './synth.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../public/js/ink/model.json');

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(args[i + 1]);
};
const PER_CLASS = argOf('per-class', 1400);
const EPOCHS = argOf('epochs', 60);
const HIDDEN = argOf('hidden', 64);
const BATCH = 64;
const LR = 0.012;

// --- data ------------------------------------------------------------------

function loadDataset() {
  setSeed(20261216);
  const raw = makeDataset(PER_CLASS);
  return raw.map((s) => ({ x: featuresOf(s.strokes), y: s.label }));
}

console.log(`generating ${PER_CLASS} samples per class across ${CLASSES.length} classes...`);
const all = loadDataset();

// Shuffle before splitting, or the validation set is one class.
let rs = 987654321;
const rand = () => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296);
for (let i = all.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [all[i], all[j]] = [all[j], all[i]];
}
const split = Math.floor(all.length * 0.85);
const train = all.slice(0, split);
const val = all.slice(split);
console.log(`train ${train.length}  validate ${val.length}`);

// Standardise each feature; the scaler ships with the model.
const mean = new Float64Array(FEATURE_COUNT);
const std = new Float64Array(FEATURE_COUNT);
for (const s of train) for (let i = 0; i < FEATURE_COUNT; i++) mean[i] += s.x[i];
for (let i = 0; i < FEATURE_COUNT; i++) mean[i] /= train.length;
for (const s of train) for (let i = 0; i < FEATURE_COUNT; i++) std[i] += (s.x[i] - mean[i]) ** 2;
for (let i = 0; i < FEATURE_COUNT; i++) std[i] = Math.sqrt(std[i] / train.length) || 1;

const norm = (x) => {
  const out = new Float64Array(FEATURE_COUNT);
  for (let i = 0; i < FEATURE_COUNT; i++) out[i] = (x[i] - mean[i]) / std[i];
  return out;
};
for (const s of train) s.z = norm(s.x);
for (const s of val) s.z = norm(s.x);

// --- model -----------------------------------------------------------------

const OUTPUTS = CLASSES.length;
const he = (fanIn) => Math.sqrt(2 / fanIn);

function initMatrix(rows, cols, scale) {
  const m = new Float64Array(rows * cols);
  for (let i = 0; i < m.length; i++) {
    // Box-Muller, so the start is a proper normal rather than a flat band.
    const u = Math.max(1e-9, rand()); const v = rand();
    m[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * scale;
  }
  return m;
}

let W1 = initMatrix(HIDDEN, FEATURE_COUNT, he(FEATURE_COUNT));
let b1 = new Float64Array(HIDDEN);
let W2 = initMatrix(OUTPUTS, HIDDEN, he(HIDDEN));
let b2 = new Float64Array(OUTPUTS);

// Adam state
const mk = (n) => new Float64Array(n);
const state = {
  mW1: mk(W1.length), vW1: mk(W1.length), mb1: mk(HIDDEN), vb1: mk(HIDDEN),
  mW2: mk(W2.length), vW2: mk(W2.length), mb2: mk(OUTPUTS), vb2: mk(OUTPUTS),
};
let step = 0;

function forward(z) {
  const h = new Float64Array(HIDDEN);
  for (let j = 0; j < HIDDEN; j++) {
    let sum = b1[j];
    const row = j * FEATURE_COUNT;
    for (let i = 0; i < FEATURE_COUNT; i++) sum += W1[row + i] * z[i];
    h[j] = sum > 0 ? sum : 0;
  }
  const o = new Float64Array(OUTPUTS);
  let max = -Infinity;
  for (let k = 0; k < OUTPUTS; k++) {
    let sum = b2[k];
    const row = k * HIDDEN;
    for (let j = 0; j < HIDDEN; j++) sum += W2[row + j] * h[j];
    o[k] = sum;
    if (sum > max) max = sum;
  }
  let total = 0;
  for (let k = 0; k < OUTPUTS; k++) { o[k] = Math.exp(o[k] - max); total += o[k]; }
  for (let k = 0; k < OUTPUTS; k++) o[k] /= total;
  return { h, p: o };
}

function adam(param, grad, m, v, lr) {
  const b1r = 0.9; const b2r = 0.999; const eps = 1e-8;
  const c1 = 1 - Math.pow(b1r, step);
  const c2 = 1 - Math.pow(b2r, step);
  for (let i = 0; i < param.length; i++) {
    m[i] = b1r * m[i] + (1 - b1r) * grad[i];
    v[i] = b2r * v[i] + (1 - b2r) * grad[i] * grad[i];
    param[i] -= (lr * (m[i] / c1)) / (Math.sqrt(v[i] / c2) + eps);
  }
}

function accuracy(set) {
  let right = 0;
  for (const s of set) {
    const { p } = forward(s.z);
    let best = 0;
    for (let k = 1; k < OUTPUTS; k++) if (p[k] > p[best]) best = k;
    if (best === s.y) right++;
  }
  return right / set.length;
}

console.log(`training ${FEATURE_COUNT} -> ${HIDDEN} -> ${OUTPUTS} for ${EPOCHS} epochs...`);
const started = Date.now();

for (let epoch = 1; epoch <= EPOCHS; epoch++) {
  for (let i = train.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [train[i], train[j]] = [train[j], train[i]];
  }

  let loss = 0;
  for (let start = 0; start < train.length; start += BATCH) {
    const batch = train.slice(start, start + BATCH);
    const gW1 = new Float64Array(W1.length); const gb1 = new Float64Array(HIDDEN);
    const gW2 = new Float64Array(W2.length); const gb2 = new Float64Array(OUTPUTS);

    for (const s of batch) {
      const { h, p } = forward(s.z);
      loss -= Math.log(Math.max(1e-12, p[s.y]));

      const dOut = new Float64Array(OUTPUTS);
      for (let k = 0; k < OUTPUTS; k++) dOut[k] = p[k] - (k === s.y ? 1 : 0);

      const dH = new Float64Array(HIDDEN);
      for (let k = 0; k < OUTPUTS; k++) {
        const row = k * HIDDEN;
        gb2[k] += dOut[k];
        for (let j = 0; j < HIDDEN; j++) {
          gW2[row + j] += dOut[k] * h[j];
          dH[j] += dOut[k] * W2[row + j];
        }
      }
      for (let j = 0; j < HIDDEN; j++) {
        if (h[j] <= 0) { dH[j] = 0; continue; }
        gb1[j] += dH[j];
        const row = j * FEATURE_COUNT;
        for (let i = 0; i < FEATURE_COUNT; i++) gW1[row + i] += dH[j] * s.z[i];
      }
    }

    const inv = 1 / batch.length;
    for (let i = 0; i < gW1.length; i++) gW1[i] *= inv;
    for (let i = 0; i < gb1.length; i++) gb1[i] *= inv;
    for (let i = 0; i < gW2.length; i++) gW2[i] *= inv;
    for (let i = 0; i < gb2.length; i++) gb2[i] *= inv;

    step++;
    adam(W1, gW1, state.mW1, state.vW1, LR);
    adam(b1, gb1, state.mb1, state.vb1, LR);
    adam(W2, gW2, state.mW2, state.vW2, LR);
    adam(b2, gb2, state.mb2, state.vb2, LR);
  }

  if (epoch % 10 === 0 || epoch === EPOCHS) {
    console.log(`  epoch ${String(epoch).padStart(3)}  loss ${(loss / train.length).toFixed(4)}`
      + `  train ${(accuracy(train) * 100).toFixed(1)}%  val ${(accuracy(val) * 100).toFixed(1)}%`);
  }
}

console.log(`trained in ${((Date.now() - started) / 1000).toFixed(1)}s`);

// --- per-class report ------------------------------------------------------

const confusion = Array.from({ length: OUTPUTS }, () => new Array(OUTPUTS).fill(0));
for (const s of val) {
  const { p } = forward(s.z);
  let best = 0;
  for (let k = 1; k < OUTPUTS; k++) if (p[k] > p[best]) best = k;
  confusion[s.y][best]++;
}
console.log('\nper class (validation):');
for (let c = 0; c < OUTPUTS; c++) {
  const total = confusion[c].reduce((a, b) => a + b, 0) || 1;
  const right = confusion[c][c];
  const worst = confusion[c]
    .map((n, k) => ({ n, k })).filter((e) => e.k !== c && e.n > 0)
    .sort((a, b) => b.n - a.n)[0];
  const note = worst ? `  (mostly confused with ${CLASSES[worst.k]})` : '';
  console.log(`  ${CLASSES[c].padEnd(16)} ${((right / total) * 100).toFixed(1).padStart(5)}%${note}`);
}

// --- export ----------------------------------------------------------------

const round = (arr, places = 5) => Array.from(arr, (v) => Number(v.toFixed(places)));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({
  version: 1,
  trainedAt: new Date().toISOString().slice(0, 10),
  source: 'synthetic strokes (tools/synth.mjs)',
  classes: CLASSES,
  featureCount: FEATURE_COUNT,
  hidden: HIDDEN,
  mean: round(mean), std: round(std),
  W1: round(W1), b1: round(b1),
  W2: round(W2), b2: round(b2),
  validationAccuracy: Number(accuracy(val).toFixed(4)),
}));
console.log(`\nwrote ${OUT}`);
