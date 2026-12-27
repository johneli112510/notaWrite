import {readContinuous,commitContinuous,progress} from './continuous.js';
import {checkBars} from './check.js';
import {readPhrase,readSketch} from './phrase.js';
// The pencil layer: a canvas over the score that captures strokes, hands
// groups to the recogniser, and clears once the note has landed.

import { Recognizer } from './recognize.js';
import { loadModel } from './classify.js';
import { makeNote, makeRest, makeChord, roomInBar, elementDuration } from '../model/score.js';

const pitch = n => n.pname.toUpperCase() + ({s:'♯',f:'♭',n:'♮'}[n.accid] || '') + n.oct;
export function describe(r) {
  if (!r || r.kind === 'miss') return r?.reason || 'Try again';
  if (r.kind === 'pending') return 'Add a head';
  if (r.kind === 'erase') return 'Erase ' + r.ids.length;
  if(r.kind==='accidental')return ({s:'Sharp',f:'Flat',n:'Natural'}[r.accid]||'Accidental')+(r.targetId?' · apply to note':' · arm for next note');
  if (!r.dur) return r.kind;
  const name = r.notes ? r.notes.map(pitch).join('+') : r.pname ? pitch(r) : 'Rest';
  return name + ' · ' + (r.dots ? 'dotted ' : '') +
    ({1:'whole',2:'half',4:'quarter',8:'eighth',16:'16th'}[r.dur] || '1/'+r.dur) +
    (r.personal?' · My Pencil':'') + (r.beam ? ' · beamed' : '') + (r.corrected ? ' (shortened)' : '');
}


const TAP_SLOP = 8;              // a finger moving less than this was a tap
const MIN_POINTS = 2;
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
    document.body.appendChild(this.canvas);

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    

    container.addEventListener('scroll', () => this.resize(), { passive: true });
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

  // Bound memory to the visible sheet even for orchestral scores.
  resize() {
    if (!this.enabled) return;
    const {left, top, width:w, height:h} = this.container.getBoundingClientRect();
    const x = left - this.container.scrollLeft, y = top - this.container.scrollTop;
    if (this.origin) {
      const dx = x - this.origin.x, dy = y - this.origin.y;
      for (const stroke of [...this.strokes, this.current?.points || []]) {
        for (const point of stroke) { point.x += dx; point.y += dy; }
      }
    }
    if (this.origin && this.origin.w !== w && (this.current || this.strokes.length)) {
      this.discard();
      this.onResult({message:'Layout changed · redraw on the new staff'});
    }
    this.origin = {x,y,w};
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    Object.assign(this.canvas.style, {left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
    if (this.canvas.width !== Math.round(w*dpr) || this.canvas.height !== Math.round(h*dpr)) {
      this.canvas.width = Math.round(w*dpr);
      this.canvas.height = Math.round(h*dpr);
      this.ctx.setTransform(dpr,0,0,dpr,0,0);
    }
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
    if (this.current || (event.pointerType === 'touch' && performance.now() < this.ignoreUntil)) return;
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

    if (event.pointerType === 'pen') this.ignoreUntil = performance.now() + 250;
    if (event.type !== 'pointercancel') this.addPoint(event, true);
    const points=this.current.points, start=points[0];
    if(event.type!=='pointercancel' && !this.strokes.length &&
       points.every(p=>Math.hypot(p.x-start.x,p.y-start.y)<(this.sketch||this.continuous?2:4))) {
      this.current=null;
      this.redraw();
      this.passThrough(event);
      return;
    }
    if (event.type !== 'pointercancel' && this.current.points.length >= MIN_POINTS) {
      this.strokes.push(this.current.points);
    }
    this.current = null;

    clearTimeout(this.timer);
    this.redraw();
    this.schedule();
  }

  /// Scrolling with a finger while the pencil is active. The browser's own
  /// panning is off on this canvas so the pen cannot drag the page out from
  /// under the stroke, so the scroll is driven from here. A finger that barely
  /// moves is a tap, and selects instead.
  beginFingerPan(event) {
    const sheet = this.container;
    if (!sheet) { this.passThrough(event); return; }

    const startY = event.clientY;
    const startX = event.clientX;
    const fromTop = sheet.scrollTop;
    const fromLeft = sheet.scrollLeft;
    let travelled = 0;

    const onMove = (move) => {
      if (this.current || move.pointerId !== event.pointerId) return;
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
      if (up.type==="pointerup" && !this.current && !this.strokes.length && travelled < TAP_SLOP) this.passThrough(event);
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
    let target=hit;
    if(!target) {
      // Allow near misses on hollow heads and narrow rests, never across a bar.
      let best=13;
      for(const node of this.container.querySelectorAll('g.note .notehead, g.rest')) {
        const b=node.getBoundingClientRect();
        const distance=Math.hypot(event.clientX-b.x-b.width/2,event.clientY-b.y-b.height/2);
        if(distance<best){best=distance;target=node.closest('g.note,g.rest');}
      }
    }
    const id=target?.dataset.id;
    this.editor.select(id || null);
    this.onResult({message:id?'Selected · press Delete to remove':'Draw a notehead and stem on the staff.'});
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
    this.changed?.();
    this.current = null;
    clearTimeout(this.timer);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // --- recognition --------------------------------------------------------

  schedule() {
    clearTimeout(this.timer);
    this.changed();
    if (!this.strokes.length) return;
    if(this.continuous){
      const state=progress(this.editor.score,this.readings());
      this.onResult({message:state.text});
      if(state.ready&&this.autoContinuous)this.timer=setTimeout(()=>this.finish(),3000);
      return;
    }
    if(this.sketch) {
      const items=this.readings();
      if(items[0]?.result.phraseSlur)this.timer=setTimeout(()=>this.finish(),450);
      else if(this.autoPhrase && items.length && items.every(i=>i.result?.dur))
        this.timer=setTimeout(()=>this.finish(),2200);
      const ready=items.every(i=>i.result?.dur);
      this.onResult({message:ready?items.map(i=>describe(i.result).split(' · ')[0]).join('  ')+(items[0]?.result.phraseSlur?' · slur':this.autoPhrase?' · pause to convert':' · slur or Convert'):'Keep writing · '+(items[0]?.result.reason||'add stems and beams')});
      return;
    }
    if (this.pause) this.timer = setTimeout(() => this.finish(), this.pause);
    else this.preview();
  }

  readings() {
    if(this.continuous)return readContinuous(this.recognizer,this.strokes);
    return (this.sketch?readSketch:readPhrase)(this.recognizer,this.strokes);
  }

  preview() {
    this.onResult({message:this.readings().map(item => describe(item.result)).join('   /   ')});
  }

  finish(explicit = false, reviewed=null) {
    if (this.current || !this.strokes.length) return;
    clearTimeout(this.timer);
    // Resolve all staff positions before engraving can move any bars.
    const items = reviewed || this.readings();
    this.saveReading?.(items);
    const invalid = items.find(({result:r}) => !r || ['pending','miss'].includes(r.kind));
    if (!items.length || invalid || (items.length > 1 && items.some(({result:r}) => !r.dur))) {
      this.onResult({message:(invalid ? describe(invalid.result) : 'Write gestures separately') + ' · Undo stroke or clear'});
      return;
    }
    if (!explicit && items.some(({result:r}) => ['erase','barline','accidental'].includes(r.kind))) {
      this.onResult({message:describe(items[0].result) + ' · Tap Convert to confirm'});
      return;
    }
    const over=checkBars(this.editor.score,items).find(row=>row.over);
    if(over){
      this.onResult({message:'Bar '+(over.mi+1)+' · '+over.summary+' · Edit reading to adjust'});
      if(explicit && !reviewed)document.getElementById('editink').click();
      return;
    }
    if(this.continuous)return commitContinuous(this,items);
    // Keep connected notes together. A group that cannot fit stays in ink
    // so the writer can correct it without silently splitting it over bars.
    if(items[0].result.sketch || items.some(item=>item.result.beam) ||
       (reviewed && items.every(({result:r})=>r.part===items[0].result.part &&
          r.mi===items[0].result.mi && r.vi===items[0].result.vi && r.index===items[0].result.index))) {
      const first=items[0].result;
      const same=items.every(({result:r},i)=>r.part===first.part && r.mi===first.mi &&
        r.vi===first.vi && r.index===first.index && r.dur);
      const room=roomInBar(this.editor.score,first.part,first.mi,first.vi);
      const left=items.reduce((sum,{result:r})=>sum.sub(elementDuration(r)),room);
      if(!same || left.num<0) {
        this.onResult({message:'Check remaining beats and note lengths. Your ink is still here.'});
        return;
      }
      const elements=items.map(({result:r})=>{
        const el=r.kind==='chord'?makeChord(r):r.kind==='rest'?makeRest(r):makeNote(r);
        if(r.beam)el.beam=r.beam;
        return el;
      });
      if(first.phraseSlur && elements.length>1) {
        elements[0].slur=true;
        elements[0].slurEnd=elements.at(-1).id;
      }
      const {part,mi,vi,index}=first;
      const ed=this.editor;
      this.discard();
      ed.history.transact(()=>{
        if(!part.measures[mi].voices[vi]) ed.history.do({type:'insertVoice',partId:part.id,mi,vi});
        elements.forEach((element,i)=>ed.history.do({type:'insertElement',partId:part.id,mi,vi,index:index+i,element}));
      });
      ed.select(elements.at(-1).id);
      ed.render();
      this.onResult({message:items.map(item=>describe(item.result)).join(' / ')});
      return;
    }
    this.discard();
    const report = this.onResult, messages = [], offsets = new Map();
    this.onResult = e => messages.push(e.message);
    try {
      for (const {group,result:r} of items) {
        if (r.dur) {
          const key = [r.part.id,r.mi,r.vi].join('/');
          r.index += offsets.get(key) || 0;
          offsets.set(key,(offsets.get(key)||0)+1);
        }
        this.apply(r,group,items.length > 1);
      }
    } finally {
      this.onResult = report;
      if (items.length > 1) this.editor.render();
    }
    report({message:messages.join('   /   ')});
  }

  apply(result, strokes, deferRender = false) {
    if (!result || result.kind === 'miss') {
      this.onResult({ ok: false, message: (result && result.reason) || 'not recognised' });
      return;
    }

    const editor = this.editor;
    const history = editor.history;
    void history;

    switch (result.kind) {
      case 'note':
      case 'chord':
      case 'rest': {
        const {pname,oct,accid,notes,dur,dots,kind,part,mi,vi,index} = result;
        const element = kind === 'note' ? makeNote({pname,oct,accid,dur,dots})
          : kind === 'chord' ? makeChord({notes,dur,dots}) : makeRest({dur,dots});
        const placed = editor.placeElement(part,mi,vi,index,element);
        if (!placed) { this.onResult({ok:false,message:'No room for that '+kind}); break; }
        editor.activePartId = part.id;
        editor.selection = element.id;
        editor.armed.dur = element.dur;
        editor.armed.dots = element.dots || 0;
        editor.armed.rest = kind === 'rest';
        if (!deferRender) editor.render();
        this.remember(strokes,kind,element.id);
        const where = placed.spilled ? ' · moved to bar ' + (placed.mi+1) : '';
        this.onResult({ok:true,message:describe({...result,dur:element.dur,dots:element.dots})+where});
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
        editor.selection = result.targetId;
        editor.toggleDot();
        this.remember(strokes, 'dot', result.targetId);
        this.onResult({ ok: true, message: 'Dot gesture', confidence: result.confidence });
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
