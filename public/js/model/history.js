// Undo and redo over the operation log. Each entry keeps the op and the
// inverse computed just before it ran, so undo never has to guess.

import { applyOp, invertOp } from './ops.js';

export class History {
  constructor(score, { limit = 500 } = {}) {
    this.score = score;
    this.limit = limit;
    this.past = [];
    this.future = [];
    this.listeners = new Set();
    this.batch = null;
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(reason) { this.listeners.forEach((fn) => fn(this.score, reason)); }

  // Group several ops into one undo step.
  transact(fn) {
    if (this.batch) { fn(); return; }
    this.batch = [];
    try {
      fn();
    } finally {
      const ops = this.batch;
      this.batch = null;
      if (ops.length === 1) this.commit(ops[0]);
      else if (ops.length > 1) this.commit({ type: 'compound', ops });
    }
  }

  // Run an op, recording how to take it back.
  do(op) {
    if (this.batch) { this.batch.push(op); return; }
    this.commit(op);
  }

  commit(op) {
    const inverse = invertOp(this.score, op);
    applyOp(this.score, op);
    this.past.push({ op, inverse });
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
    this.emit('do');
  }

  undo() {
    const entry = this.past.pop();
    if (!entry) return false;
    applyOp(this.score, entry.inverse);
    this.future.push(entry);
    this.emit('undo');
    return true;
  }

  redo() {
    const entry = this.future.pop();
    if (!entry) return false;
    applyOp(this.score, entry.op);
    this.past.push(entry);
    this.emit('redo');
    return true;
  }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  // The log, for sync and for replaying a session later.
  log() { return this.past.map((e) => e.op); }
}
