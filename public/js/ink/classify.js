// Runs the trained symbol classifier. Two matrix multiplies - well under a
// millisecond, so recognition never waits on it.

import { featuresOf, FEATURE_COUNT } from './features.js';

let model = null;
let loading = null;

export async function loadModel(url = new URL('./model.json', import.meta.url)) {
  if (model) return model;
  if (!loading) {
    loading = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`model.json: ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (data.featureCount !== FEATURE_COUNT) {
          // The feature extractor and the weights must agree exactly, or every
          // prediction is noise. Better to fail loudly here.
          throw new Error(
            `model expects ${data.featureCount} features, this build produces ${FEATURE_COUNT}`,
          );
        }
        model = data;
        return model;
      }).catch(error => { loading = null; throw error; });
  }
  return loading;
}

export function isLoaded() { return !!model; }
export function classes() { return model ? model.classes : []; }

/// Ranked guesses for one candidate symbol, most likely first.
export function classify(strokes) {
  if (!model) return [];

  const x = featuresOf(strokes);
  const { mean, std, W1, b1, W2, b2, hidden, classes: names } = model;
  const n = FEATURE_COUNT;

  const h = new Float64Array(hidden);
  for (let j = 0; j < hidden; j++) {
    let sum = b1[j];
    const row = j * n;
    for (let i = 0; i < n; i++) sum += W1[row + i] * ((x[i] - mean[i]) / std[i]);
    h[j] = sum > 0 ? sum : 0;
  }

  const out = new Float64Array(names.length);
  let max = -Infinity;
  for (let k = 0; k < names.length; k++) {
    let sum = b2[k];
    const row = k * hidden;
    for (let j = 0; j < hidden; j++) sum += W2[row + j] * h[j];
    out[k] = sum;
    if (sum > max) max = sum;
  }

  let total = 0;
  for (let k = 0; k < names.length; k++) { out[k] = Math.exp(out[k] - max); total += out[k]; }

  return Array.from(out, (v, k) => ({ label: names[k], score: v / total }))
    .sort((a, b) => b.score - a.score);
}
