// The pencil layer: a canvas over the score that captures strokes, hands
// groups to the recogniser, and clears once the note has landed.

import { Recognizer } from './recognize.js';
import { loadModel } from './classify.js';
import { makeNote, makeRest, makeChord } from '../model/score.js';

const GROUP_PAUSE_MS = 520;      // pen up this long closes the symbol
const TAP_SLOP = 8;              // a finger moving less than this was a tap
const MIN_POINTS = 3;
const TRAINING_KEY = 'notawrite.corrections.v1';

export class InkCanvas {
  constructor({ container, editor, onResult }) {
    this.container = container;
    this.editor = editor;
    this.onResult = onResult || (() => {});
    this.recognizer = new Recognizer(editor);

    this.enabled = false;
    this.fingerDraws = false;
    this.strokes = [];
    this.current = null;
    this.timer = null;
    this.lastRecognition = null;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ink';
    this.ctx = this.canvas.getContext('2d');
    container.appendChild(this.canvas);

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('pointerleave', this.onPointerUp);

    container.addEventListener('scroll', () => this.redraw(), { passive: true });
    window.addEventListener('resize', () => this.resize());
  }

  async load() {
    await loadModel();
    return this;
  }

  setEnabled(on) {
    this.enabled = on;
    this.canvas.classList.toggle('is-on', on);
    if (!on) this.discard();
    this.resize();
  }

  setFingerDraws(on) { this.fingerDraws = on; }

  /// The canvas covers the whole scrollable score, so ink stays put when the
  /// page is scrolled.
  resize() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.max(this.container.clientWidth, this.container.scrollWidth);
    const h = Math.max(this.container.clientHeight, this.container.scrollHeight);
    if (!w || !h) return;

    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }

  // --- input --------------------------------------------------------------

  accepts(event) {
    if (!this.enabled) return false;
    if (event.pointerType === 'pen') return true;
    if (event.pointerType === 'touch') return this.fingerDraws;
    return event.pointerType === 'mouse' && event.buttons === 1;
  }

  onPointerDown(event) {
    if (!this.accepts(event)) {
      // The canvas sits on top of the score, so a finger tap would otherwise
      // hit nothing. Selecting still works; placing notes does not, which is
      // the point of pencil mode. A finger drag scrolls the score, which the
      // browser can no longer do for us while the canvas is live.
      if (this.enabled) {
        if (event.pointerType === 'touch') this.beginFingerPan(event);
        else this.passThrough(event);
      }
      return;
    }
    event.preventDefault();
    // Capture keeps the stroke alive if the pen leaves the canvas mid-draw.
    try { this.canvas.setPointerCapture(event.pointerId); } catch (_) { /* not a live pointer */ }
    clearTimeout(this.timer);

    this.current = { id: event.pointerId, points: [] };
    this.addPoint(event);
  }

  onPointerMove(event) {
    if (!this.current || event.pointerId !== this.current.id) return;
    event.preventDefault();

    // Coalesced events carry every sample the browser batched between frames,
    // which is the difference between a smooth curve and a polygon. The list
    // comes back empty for synthetic events and in some browsers, so the event
    // itself is the fallback - without it the stroke silently loses points.
    let batch = [];
    if (event.getCoalescedEvents) {
      try { batch = event.getCoalescedEvents() || []; } catch (_) { batch = []; }
    }
    if (!batch.length) batch = [event];
    for (const e of batch) this.addPoint(e, true);
  }

  onPointerUp(event) {
    if (!this.current || event.pointerId !== this.current.id) return;
    event.preventDefault();

    if (this.current.points.length >= MIN_POINTS) {
      this.strokes.push(this.current.points);
    }
    this.current = null;

    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(), GROUP_PAUSE_MS);
  }

  /// Scrolling with a finger while the pencil is active. The browser's own
  /// panning is off on this canvas so the pen cannot drag the page out from
  /// under the stroke, so the scroll is driven from here. A finger that barely
  /// moves is a tap, and selects instead.
  beginFingerPan(event) {
    const sheet = this.canvas.closest('.sheet') || this.canvas.parentElement;
    if (!sheet) { this.passThrough(event); return; }

    const startY = event.clientY;
    const startX = event.clientX;
    const fromTop = sheet.scrollTop;
    const fromLeft = sheet.scrollLeft;
    let travelled = 0;

    const onMove = (move) => {
      if (move.pointerId !== event.pointerId) return;
      const dy = move.clientY - startY;
      const dx = move.clientX - startX;
      travelled = Math.max(travelled, Math.abs(dy), Math.abs(dx));
      sheet.scrollTop = fromTop - dy;
      sheet.scrollLeft = fromLeft - dx;
    };

    const onUp = (up) => {
      if (up.pointerId !== event.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (travelled < TAP_SLOP) this.passThrough(event);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  passThrough(event) {
    const previous = this.canvas.style.pointerEvents;
    this.canvas.style.pointerEvents = 'none';
    const under = document.elementFromPoint(event.clientX, event.clientY);
    this.canvas.style.pointerEvents = previous;

    const hit = under && under.closest && under.closest('g.note, g.rest, g.chord');
    if (hit && hit.dataset.id) this.editor.select(hit.dataset.id);
  }

  addPoint(event, draw = false) {
    if (!this.current) return;
    const point = {
      x: event.clientX,
      y: event.clientY,
      p: event.pressure > 0 ? event.pressure : 0.5,
    };
    const points = this.current.points;
    const last = points[points.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.6) return;

    points.push(point);
    if (draw && last) this.drawSegment(last, point);
  }

  // --- drawing ------------------------------------------------------------

  local(point) {
    const box = this.canvas.getBoundingClientRect();
    return { x: point.x - box.left, y: point.y - box.top };
  }

  drawSegment(from, to) {
    const a = this.local(from);
    const b = this.local(to);
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(47, 109, 246, 0.92)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.1 + (to.p || 0.5) * 2.6;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  redraw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const all = this.current ? [...this.strokes, this.current.points] : this.strokes;
    for (const stroke of all) {
      for (let i = 1; i < stroke.length; i++) this.drawSegment(stroke[i - 1], stroke[i]);
    }
  }

  discard() {
    this.strokes = [];
    this.current = null;
    clearTimeout(this.timer);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // --- recognition --------------------------------------------------------

  finish() {
    if (!this.strokes.length) return;
    const strokes = this.strokes;
    const groups = this.recognizer.groupStrokes(strokes);

    // One symbol: the old path, including the wait for a note still being
    // drawn. A lone stem is usually half a note, not a failure.
    if (groups.length <= 1) {
      const result = this.recognizer.read(groups[0] || strokes);
      if (result && result.kind === 'pending') {
        this.timer = setTimeout(() => {
          this.strokes = strokes;
          this.forceFinish();
        }, GROUP_PAUSE_MS * 2);
        return;
      }
      this.discard();
      this.apply(result, groups[0] || strokes);
      return;
    }

    // A phrase. Each group is read against the score the groups before it have
    // already changed, so the notes land in the order they were written rather
    // than all claiming the same slot. Per-symbol feedback is collected and
    // reported once, because eight toasts for eight notes is not feedback.
    this.discard();
    const say = this.onResult;
    const log = [];
    this.onResult = (entry) => log.push(entry);

    try {
      for (const group of groups) {
        const result = this.recognizer.read(group);
        // A stem that lost its head to the grouping is not worth waiting for
        // in the middle of a phrase; it is reported with the rest.
        this.apply(result && result.kind === 'pending'
          ? { kind: 'miss', reason: 'incomplete note' }
          : result, group);
      }
    } finally {
      this.onResult = say;
    }

    const placed = log.filter((e) => e.ok).length;
    const failed = log.length - placed;
    this.onResult({
      ok: placed > 0,
      message: failed
        ? `${placed} of ${log.length} read · ${failed} not recognised`
        : `${placed} symbols`,
    });
  }

  forceFinish() {
    const strokes = this.strokes;
    if (!strokes.length) return;
    const result = this.recognizer.read(strokes);
    this.discard();
    this.apply(result && result.kind === 'pending' ? { kind: 'miss', reason: 'incomplete note' } : result, strokes);
  }

  apply(result, strokes) {
    if (!result || result.kind === 'miss') {
      this.onResult({ ok: false, message: (result && result.reason) || 'not recognised' });
      return;
    }

    const editor = this.editor;
    const history = editor.history;
    void history;

    switch (result.kind) {
      case 'note': {
        const element = makeNote({
          pname: result.pname, oct: result.oct, accid: result.accid,
          dur: result.dur, dots: result.dots,
        });
        // The editor owns the bar-capacity rule, so drawn notes obey it too.
        const placed = editor.placeElement(result.part, result.mi, result.vi, result.index, element);
        if (!placed) { this.onResult({ ok: false, message: 'no room for that note' }); break; }

        editor.activePartId = result.part.id;
        editor.selection = element.id;
        editor.render();
        this.remember(strokes, 'note', element.id);

        const where = placed.spilled ? ` · moved to bar ${placed.mi + 1}` : '';
        const fixed = result.corrected ? ' · shortened to fit' : '';
        this.onResult({
          ok: true,
          message: `${result.pname.toUpperCase()}${result.oct}${fixed}${where}`,
          confidence: result.confidence,
        });
        break;
      }

      case 'chord': {
        const element = makeChord({
          notes: result.notes, dur: result.dur, dots: result.dots,
        });
        const placed = editor.placeElement(result.part, result.mi, result.vi, result.index, element);
        if (!placed) { this.onResult({ ok: false, message: 'no room for that chord' }); break; }

        editor.activePartId = result.part.id;
        editor.selection = element.id;
        editor.render();
        this.remember(strokes, 'chord', element.id);

        const names = result.notes.map((n) => `${n.pname.toUpperCase()}${n.oct}`).join(' ');
        const where = placed.spilled ? ` · moved to bar ${placed.mi + 1}` : '';
        this.onResult({ ok: true, message: `${names}${where}`, confidence: result.confidence });
        break;
      }

      case 'rest': {
        const element = makeRest({ dur: result.dur, dots: result.dots });
        const placed = editor.placeElement(result.part, result.mi, result.vi, result.index, element);
        if (!placed) { this.onResult({ ok: false, message: 'no room for that rest' }); break; }

        editor.selection = element.id;
        editor.render();
        this.remember(strokes, 'rest', element.id);
        this.onResult({
          ok: true,
          message: placed.spilled ? `Rest · moved to bar ${placed.mi + 1}` : 'Rest',
          confidence: result.confidence,
        });
        break;
      }

      case 'accidental': {
        if (!result.targetId) {
          editor.armed.accid = result.accid;
          editor.onStateChange(editor);
          this.onResult({ ok: true, message: 'Accidental armed for the next note' });
          break;
        }
        history.do({ type: 'patchElement', elementId: result.targetId, patch: { accid: result.accid } });
        editor.selection = result.targetId;
        editor.render();
        this.remember(strokes, 'accidental', result.targetId);
        this.onResult({ ok: true, message: 'Accidental', confidence: result.confidence });
        break;
      }

      case 'dot': {
        history.do({ type: 'patchElement', elementId: result.targetId, patch: { dots: 1 } });
        editor.render();
        this.remember(strokes, 'dot', result.targetId);
        this.onResult({ ok: true, message: 'Dotted', confidence: result.confidence });
        break;
      }

      case 'tie': {
        history.do({ type: 'patchElement', elementId: result.targetId, patch: { tie: 'i' } });
        editor.render();
        this.remember(strokes, 'tie', result.targetId);
        this.onResult({ ok: true, message: 'Tied', confidence: result.confidence });
        break;
      }

      case 'erase': {
        // Scribbling something out removes it, as one undo step however many
        // notes the scribble crossed.
        const removed = editor.deleteElements(result.ids);
        this.onResult({
          ok: removed > 0,
          message: removed === 1 ? 'Erased' : `Erased ${removed}`,
        });
        break;
      }

      case 'barline': {
        // A barline drawn in the middle of a bar means "end it here".
        history.do({ type: 'insertMeasure', index: result.mi + 1 });
        editor.render();
        this.onResult({ ok: true, message: 'Bar added', confidence: result.confidence });
        break;
      }

      default:
        this.onResult({ ok: false, message: 'not recognised' });
    }
  }

  // --- learning from corrections ------------------------------------------

  /// Keeps the strokes that produced an element. If the user then changes or
  /// deletes it, that is a labelled mistake worth storing - the raw material
  /// for training a model on your own handwriting.
  remember(strokes, kind, elementId) {
    this.lastRecognition = { strokes, kind, elementId, at: Date.now() };
  }

  /// Called by the editor when something is edited soon after being drawn.
  noteCorrection(elementId, correctedTo) {
    const last = this.lastRecognition;
    if (!last || last.elementId !== elementId) return;
    if (Date.now() - last.at > 20000) return;

    try {
      const log = JSON.parse(localStorage.getItem(TRAINING_KEY) || '[]');
      log.push({
        at: new Date().toISOString(),
        was: last.kind,
        corrected: correctedTo,
        // Rounded: this is shape data, not a recording of the hand.
        strokes: last.strokes.map((s) => s.map((p) => [Math.round(p.x), Math.round(p.y)])),
      });
      while (log.length > 500) log.shift();
      localStorage.setItem(TRAINING_KEY, JSON.stringify(log));
    } catch (_) { /* storage full or private: not worth interrupting for */ }

    this.lastRecognition = null;
  }

  static corrections() {
    try { return JSON.parse(localStorage.getItem(TRAINING_KEY) || '[]'); } catch (_) { return []; }
  }

  static clearCorrections() {
    try { localStorage.removeItem(TRAINING_KEY); } catch (_) { /* nothing to do */ }
  }
}

export { TRAINING_KEY };
