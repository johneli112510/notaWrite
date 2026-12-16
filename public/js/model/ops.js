// Every mutation goes through an operation. Each one knows how to invert
// itself against the state it is about to change, which is what makes undo
// exact and gives us a replayable log for sync later.

import { makeMeasure, makeVoice, cloneScore } from './score.js';

function part(score, partId) {
  const p = score.parts.find((x) => x.id === partId);
  if (!p) throw new Error(`ops: no part ${partId}`);
  return p;
}

function voiceAt(score, op) {
  const p = part(score, op.partId);
  const m = p.measures[op.mi];
  if (!m) throw new Error(`ops: no measure ${op.mi}`);
  const v = m.voices[op.vi];
  if (!v) throw new Error(`ops: no voice ${op.vi}`);
  return v;
}

function locate(score, elementId) {
  for (const p of score.parts) {
    for (let mi = 0; mi < p.measures.length; mi++) {
      for (let vi = 0; vi < p.measures[mi].voices.length; vi++) {
        const els = p.measures[mi].voices[vi].elements;
        const ei = els.findIndex((e) => e.id === elementId);
        if (ei !== -1) return { partId: p.id, mi, vi, ei, element: els[ei] };
      }
    }
  }
  throw new Error(`ops: no element ${elementId}`);
}

export const handlers = {
  compound: {
    apply(score, op) { op.ops.forEach((o) => applyOp(score, o)); },
    invert(score, op) {
      // Invert against a scratch copy so each step sees the state it will meet.
      const scratch = cloneScore(score);
      const inverses = op.ops.map((o) => {
        const inv = invertOp(scratch, o);
        applyOp(scratch, o);
        return inv;
      });
      return { type: 'compound', ops: inverses.reverse() };
    },
  },

  insertElement: {
    apply(score, op) { voiceAt(score, op).elements.splice(op.index, 0, op.element); },
    invert(score, op) {
      return { type: 'removeElement', partId: op.partId, mi: op.mi, vi: op.vi, index: op.index };
    },
  },

  removeElement: {
    apply(score, op) { voiceAt(score, op).elements.splice(op.index, 1); },
    invert(score, op) {
      const el = voiceAt(score, op).elements[op.index];
      if (!el) throw new Error('ops: removeElement out of range');
      return {
        type: 'insertElement', partId: op.partId, mi: op.mi, vi: op.vi,
        index: op.index, element: JSON.parse(JSON.stringify(el)),
      };
    },
  },

  replaceElement: {
    apply(score, op) { voiceAt(score, op).elements[op.index] = op.element; },
    invert(score, op) {
      const el = voiceAt(score, op).elements[op.index];
      return {
        type: 'replaceElement', partId: op.partId, mi: op.mi, vi: op.vi,
        index: op.index, element: JSON.parse(JSON.stringify(el)),
      };
    },
  },

  // Change fields on one note or rest: pitch, duration, accidental, tie.
  patchElement: {
    apply(score, op) {
      const { element } = locate(score, op.elementId);
      Object.assign(element, op.patch);
    },
    invert(score, op) {
      const { element } = locate(score, op.elementId);
      const before = {};
      for (const key of Object.keys(op.patch)) {
        before[key] = JSON.parse(JSON.stringify(element[key] ?? null));
      }
      return { type: 'patchElement', elementId: op.elementId, patch: before };
    },
  },

  patchMeasure: {
    apply(score, op) {
      for (const p of score.parts) {
        const m = p.measures[op.mi];
        if (m) Object.assign(m, op.patch);
      }
    },
    invert(score, op) {
      const m = score.parts[0].measures[op.mi];
      const before = {};
      for (const key of Object.keys(op.patch)) {
        before[key] = JSON.parse(JSON.stringify(m[key] ?? null));
      }
      return { type: 'patchMeasure', mi: op.mi, patch: before };
    },
  },

  // Meter, key and tempo change for the whole score at a bar; a clef changes
  // for one part only, so it gets an op of its own.
  patchPartMeasure: {
    apply(score, op) {
      const m = part(score, op.partId).measures[op.mi];
      if (m) Object.assign(m, op.patch);
    },
    invert(score, op) {
      const m = part(score, op.partId).measures[op.mi];
      const before = {};
      for (const key of Object.keys(op.patch)) {
        before[key] = JSON.parse(JSON.stringify(m[key] ?? null));
      }
      return { type: 'patchPartMeasure', partId: op.partId, mi: op.mi, patch: before };
    },
  },

  patchScoreDef: {
    apply(score, op) { Object.assign(score.scoreDef, op.patch); },
    invert(score, op) {
      const before = {};
      for (const key of Object.keys(op.patch)) before[key] = score.scoreDef[key];
      return { type: 'patchScoreDef', patch: before };
    },
  },

  patchScore: {
    apply(score, op) { Object.assign(score, op.patch); },
    invert(score, op) {
      const before = {};
      for (const key of Object.keys(op.patch)) before[key] = score[key];
      return { type: 'patchScore', patch: before };
    },
  },

  patchPart: {
    apply(score, op) { Object.assign(part(score, op.partId), op.patch); },
    invert(score, op) {
      const p = part(score, op.partId);
      const before = {};
      for (const key of Object.keys(op.patch)) before[key] = p[key];
      return { type: 'patchPart', partId: op.partId, patch: before };
    },
  },

  // Bars are kept aligned across parts, so they are added and removed together.
  insertMeasure: {
    apply(score, op) {
      score.parts.forEach((p, i) => {
        const m = op.measures ? JSON.parse(JSON.stringify(op.measures[i])) : makeMeasure();
        p.measures.splice(op.index, 0, m);
      });
    },
    invert(score, op) { return { type: 'removeMeasure', index: op.index }; },
  },

  removeMeasure: {
    apply(score, op) { score.parts.forEach((p) => p.measures.splice(op.index, 1)); },
    invert(score, op) {
      const measures = score.parts.map((p) => JSON.parse(JSON.stringify(p.measures[op.index])));
      return { type: 'insertMeasure', index: op.index, measures };
    },
  },

  insertVoice: {
    apply(score, op) {
      const m = part(score, op.partId).measures[op.mi];
      m.voices.splice(op.vi, 0, op.voice || makeVoice(m.voices.length + 1, []));
    },
    invert(score, op) { return { type: 'removeVoice', partId: op.partId, mi: op.mi, vi: op.vi }; },
  },

  removeVoice: {
    apply(score, op) { part(score, op.partId).measures[op.mi].voices.splice(op.vi, 1); },
    invert(score, op) {
      const v = part(score, op.partId).measures[op.mi].voices[op.vi];
      return {
        type: 'insertVoice', partId: op.partId, mi: op.mi, vi: op.vi,
        voice: JSON.parse(JSON.stringify(v)),
      };
    },
  },

  insertPart: {
    apply(score, op) { score.parts.splice(op.index, 0, op.part); },
    invert(score, op) { return { type: 'removePart', index: op.index }; },
  },

  movePart: {
    apply(score, op) {
      const [part] = score.parts.splice(op.from, 1);
      if (part) score.parts.splice(op.to, 0, part);
    },
    invert(score, op) { return { type: 'movePart', from: op.to, to: op.from }; },
  },

  setGroups: {
    apply(score, op) { score.groups = op.groups; },
    invert(score, op) {
      return { type: 'setGroups', groups: JSON.parse(JSON.stringify(score.groups || [])) };
    },
  },

  removePart: {
    apply(score, op) { score.parts.splice(op.index, 1); },
    invert(score, op) {
      return {
        type: 'insertPart', index: op.index,
        part: JSON.parse(JSON.stringify(score.parts[op.index])),
      };
    },
  },
};

export function applyOp(score, op) {
  const h = handlers[op.type];
  if (!h) throw new Error(`ops: unknown op ${op.type}`);
  h.apply(score, op);
  return score;
}

export function invertOp(score, op) {
  const h = handlers[op.type];
  if (!h) throw new Error(`ops: unknown op ${op.type}`);
  return h.invert(score, op);
}

export { locate };
