// The editing surface. Clicks and keys turn into operations; nothing here
// mutates the score directly.

import {
  makeNote, makeRest, makeChord, clefAt, newId, findMeasure, findElement, fromDiatonicIndex,
  sylAt, withSyl, verseCount,
  diatonicIndex, measureFill, makePartLike, elementDuration, barCapacity,
  roomInBar, findBarWithRoom, largestThatFits, CLEFS,
} from '../model/score.js';
import { durationToRational } from '../model/rational.js';
import { scoreToMei } from '../render/mei.js';
import { Engraver, staffGeometry, toStaffSpace } from '../render/engraver.js';

// Diatonic index of the bottom staff line for each clef.
const CLEF_BOTTOM = { treble: 30, treble8vb: 30, bass: 18, alto: 24, tenor: 22, percussion: 24 };
const MIN_INDEX = 14;   // C2
const MAX_INDEX = 49;   // B6

export class Editor {
  constructor({ container, history, onStateChange }) {
    this.container = container;
    this.history = history;
    this.onStateChange = onStateChange || (() => {});
    this.engraver = new Engraver();

    this.selection = null;        // element id
    this.armed = { dur: 4, dots: 0, accid: null, rest: false, chord: false };
    this.activeVoice = 0;
    this.lyricVerse = 1;
    this.activePartId = null;
    this.playingIds = new Set();
    this.pendingRender = null;
    this.lastMei = '';
  }

  get score() { return this.history.score; }

  async init() {
    // The engraved pages get their own element. Writing straight into the
    // container would tear out anything layered over the score on every
    // re-render.
    this.pages = this.container.querySelector('.sheet__pages');
    if (!this.pages) {
      this.pages = document.createElement('div');
      this.pages.className = 'sheet__pages';
      this.container.insertBefore(this.pages, this.container.firstChild);
    }

    await this.engraver.init();
    this.activePartId = this.score.parts[0].id;
    this.container.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('resize', () => this.scheduleRender());
    this.render();
  }

  // --- rendering ---------------------------------------------------------

  scheduleRender() {
    if (this.pendingRender) return;
    this.pendingRender = requestAnimationFrame(() => {
      this.pendingRender = null;
      this.render();
    });
  }

  render() {
    const width = Math.max(320, this.container.clientWidth - 8);
    // Slightly smaller notation on a phone, full size on a tablet or desktop.
    const scale = Math.round((width < 560 ? 58 : width < 900 ? 64 : 68) * (this.zoom || 1));
    this.engraver.setLayout({ width, scale, wideBars:this.wideBars, staves: this.score.parts.length });

    let mei = scoreToMei(this.score);
    if(this.wideBars)mei=mei.split('</measure>').map((s,i,a)=>i>0 && i<a.length-1?'<sb/>'+s:s).join('</measure>');
    this.lastMei = mei;

    const target = this.pages || this.container;

    try {
      this.engraver.load(mei);
    } catch (err) {
      target.innerHTML = `<p class="render-error">${err.message}</p>`;
      return;
    }

    const pages = [];
    for (let p = 1; p <= this.engraver.pageCount; p++) pages.push(this.engraver.renderPage(p));
    target.innerHTML = pages.join('');

    this.engraver.buildTimemap();
    this.addStaffHitAreas();
    this.decorate();
    this.onStateChange(this);
  }

  // An SVG group only receives a click where something is actually painted, so
  // tapping between two staff lines would otherwise hit nothing at all. Each
  // staff gets a transparent rectangle behind its contents, reaching a few
  // ledger lines above and below, which is also the range you can write in.
  addStaffHitAreas() {
    for (const staffEl of this.container.querySelectorAll('g.staff')) {
      if (staffEl.querySelector(':scope > rect.staff-hit')) continue;

      const geo = staffGeometry(staffEl);
      if (!geo) continue;

      const firstLine = staffEl.querySelector('path');
      const d = firstLine ? firstLine.getAttribute('d') : '';
      const m = d.match(/M\s*(-?[\d.]+)\s+-?[\d.]+\s*L\s*(-?[\d.]+)/);
      if (!m) continue;

      const x1 = parseFloat(m[1]);
      const x2 = parseFloat(m[2]);
      const pad = geo.gap * 3.5;

      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('class', 'staff-hit');
      rect.setAttribute('x', x1);
      rect.setAttribute('y', geo.topY - pad);
      rect.setAttribute('width', Math.max(0, x2 - x1));
      rect.setAttribute('height', (geo.bottomY - geo.topY) + pad * 2);
      rect.setAttribute('fill', 'transparent');
      rect.setAttribute('pointer-events', 'all');
      staffEl.insertBefore(rect, staffEl.firstChild);
    }
  }

  decorate() {
    // Selection
    if (this.selection) {
      const el = this.container.querySelector(`[data-id="${cssEscape(this.selection)}"]`);
      if (el) el.classList.add('is-selected');
    }
    // Sounding notes
    for (const id of this.playingIds) {
      const el = this.container.querySelector(`[data-id="${cssEscape(id)}"]`);
      if (el) el.classList.add('is-playing');
    }
    this.markBarFill();
  }

  // A bar that does not add up is the commonest mistake in notation entry,
  // so it is shown rather than silently allowed.
  markBarFill() {
    for (const part of this.score.parts) {
      for (let mi = 0; mi < part.measures.length; mi++) {
        const measure = part.measures[mi];
        const staffEl = this.container.querySelector(`g.staff[data-id^="${cssEscape(measure.id)}-s"]`);
        if (!staffEl) continue;

        const fill = measureFill(this.score, part, mi);
        if (fill.state === 'exact') continue;
        // A bar nobody has written in yet is not a mistake, so it is left alone.
        const started = measure.voices.some((v) => v.elements.length > 0);
        if (fill.state === 'short' && !started) continue;

        const geo = staffGeometry(staffEl);
        if (!geo) continue;

        const first = staffEl.querySelector('path');
        const d = first ? first.getAttribute('d') : '';
        const m = d.match(/M\s*(-?[\d.]+)\s+-?[\d.]+\s*L\s*(-?[\d.]+)/);
        if (!m) continue;

        const x1 = parseFloat(m[1]);
        const x2 = parseFloat(m[2]);
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', x1);
        rect.setAttribute('y', geo.bottomY + geo.gap * 1.5);
        rect.setAttribute('width', Math.max(0, x2 - x1));
        rect.setAttribute('height', 24);
        rect.setAttribute('class', `bar-fill bar-fill--${fill.state}`);
        staffEl.appendChild(rect);
      }
    }
  }

  // --- pointer -----------------------------------------------------------

  onPointerDown(event) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;

    // A signature, clef or tempo mark opens the bar inspector rather than
    // writing anything - the same gesture other editors use.
    const marking = event.target.closest('g.meterSig, g.keySig, g.clef, g.tempo');
    if (marking) {
      const staffEl = marking.closest('g.staff');
      const staffId = staffEl ? (staffEl.dataset.id || '').replace(/-s\d+$/, '') : '';
      const found = staffId ? findMeasure(this.score, staffId) : null;
      if (found) {
        this.activePartId = found.part.id;
        this.setFocusBar(found.mi);
        this.onInspect(found.mi);
        event.preventDefault();
        return;
      }
    }

    const hit = event.target.closest('g.note, g.rest, g.chord');
    if (hit && hit.dataset.id) {
      // Tapping an existing element selects it; it does not add anything.
      this.select(hit.dataset.id);
      event.preventDefault();
      this.beginPitchDrag(event, hit);
      return;
    }

    const staffEl = event.target.closest('g.staff');
    if (!staffEl) return;
    event.preventDefault();
    this.startEntry(event,staffEl);
  }

  /// Drag a note up or down to change its pitch. This is the only way to do it
  /// without a hardware keyboard, so it has to work on any note in any bar and
  /// any voice - which it does, because it edits whatever was tapped.
  ///
  /// The note is moved with an SVG transform while the finger is down rather
  /// than re-engraved on every frame: Verovio relays out the whole score, which
  /// is far too slow to do per pointer move. The real edit lands once, on
  /// release, so the whole drag is a single undo step.
  beginPitchDrag(event, node) {
    const hit = findElement(this.score, node.dataset.id);
    if (!hit || hit.element.kind === 'rest') return;

    const staffEl = node.closest('g.staff');
    const geo = staffEl && staffGeometry(staffEl);
    const start = staffEl && toStaffSpace(staffEl, event.clientX, event.clientY);
    if (!geo || !start || !geo.halfStep) return;

    // A chord moves as a whole, so its lowest note sets the floor and its
    // highest the ceiling.
    const indices = hit.element.kind === 'chord'
      ? hit.element.notes.map((n) => diatonicIndex(n.pname, n.oct))
      : [diatonicIndex(hit.element.pname, hit.element.oct)];
    const lowest = Math.min(...indices);
    const highest = Math.max(...indices);

    const drag = {
      node, geo, staffEl, startY: start.y, steps: 0, moved: false,
      min: MIN_INDEX - lowest, max: MAX_INDEX - highest,
    };
    this.drag = drag;

    const onMove = (move) => {
      if(move.pointerId!==event.pointerId)return;
      const at = toStaffSpace(drag.staffEl, move.clientX, move.clientY);
      if (!at) return;
      const steps = clamp(
        Math.round((drag.startY - at.y) / drag.geo.halfStep), drag.min, drag.max,
      );
      if (steps === drag.steps) return;
      drag.steps = steps;
      drag.moved = true;
      // Up the staff is down in SVG coordinates.
      drag.node.setAttribute('transform', `translate(0,${-steps * drag.geo.halfStep})`);
      drag.node.classList.add('is-dragging');
      this.onPitchDrag(steps);
    };

    const onUp = up => {
      if(up.pointerId!==event.pointerId)return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      this.drag = null;
      drag.node.removeAttribute('transform');
      drag.node.classList.remove('is-dragging');
      this.onPitchDrag(null);
      if (up.type==='pointerup' && drag.moved && drag.steps !== 0) this.transposeSelection(drag.steps);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  /// What the selected note would be called after moving by `steps`, for the
  /// readout during a drag. A chord reports its lowest note.
  pitchAfter(steps) {
    if (!this.selection) return '';
    const hit = findElement(this.score, this.selection);
    if (!hit || hit.element.kind === 'rest') return '';
    const el = hit.element;
    const base = el.kind === 'chord'
      ? Math.min(...el.notes.map((n) => diatonicIndex(n.pname, n.oct)))
      : diatonicIndex(el.pname, el.oct);
    const { pname, oct } = fromDiatonicIndex(clamp(base + steps, MIN_INDEX, MAX_INDEX));
    return `${pname.toUpperCase()}${oct}`;
  }

  /// Set by the app to show what pitch a drag has reached. Null ends it.
  onPitchDrag() {}

  insertAtPoint(staffEl, clientX, clientY) {
    const staffId = staffEl.dataset.id || '';
    const measureId = staffId.replace(/-s\d+$/, '');
    const found = findMeasure(this.score, measureId);
    if (!found) return;

    const { part, measure, mi } = found;
    const vi = this.activeVoice;
    if (vi > measure.voices.length) { this.onPlacement({blocked:'voice'}); return; }
    const voice = measure.voices[vi];

    const geo = staffGeometry(staffEl);
    const point = toStaffSpace(staffEl, clientX, clientY);
    if (!geo || !point) return;

    const base = CLEF_BOTTOM[clefAt(part,mi)] ?? CLEF_BOTTOM.treble;
    const steps = Math.round((geo.bottomY - point.y) / geo.halfStep);
    const index = clamp(base + steps, MIN_INDEX, MAX_INDEX);
    const { pname, oct } = fromDiatonicIndex(index);

    // Chord mode: the tap adds a notehead to what is selected rather than
    // putting another note further along the bar.
    if (this.armed.chord && !this.armed.rest && this.selection) {
      const id = this.addToChord(this.selection, pname, oct, this.armed.accid);
      if (id) { this.select(id); return; }
    }

    const element = this.armed.rest
      ? makeRest({ dur: this.armed.dur, dots: this.armed.dots })
      : makeNote({ pname, oct, accid: this.armed.accid, dur: this.armed.dur, dots: this.armed.dots });

    const anchor=this.selection && findElement(this.score,this.selection);
    const insertIndex=anchor && anchor.part===part && anchor.mi===mi && anchor.vi===vi ?
      anchor.ei+1 : voice ? this.insertIndexForX(staffEl,voice,point.x) : 0;

    const placed=this.enter(part,mi,vi,insertIndex,element);
    if(!placed)return;
    if (placed.spilled) {
      this.onPlacement({ spilled: true, added: placed.added, bar: placed.mi + 1 });
    }
  }

  /// Overridden by the app so it can say when a note moved to the next bar.
  onPlacement() {}

  /// Overridden by the app to open the panel on the bar that was tapped.
  onInspect() {}

  // Where in the voice the click lands, judged against what is already drawn.
  insertIndexForX(staffEl, voice, x) {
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

  // --- placing -----------------------------------------------------------

  /// The one way anything enters the score. A bar is never allowed past its
  /// time signature: when there is no room the note flows into the next bar,
  /// and a new bar is made if the score runs out. A value longer than a whole
  /// bar is clipped to the bar, because there is nowhere else for it to go.
  placeElement(part, mi, vi, index, element) {
    const capacity = barCapacity(this.score, part, mi);
    const ensureVoice = (atMi, atVi) => {
      const measure = part.measures[atMi];
      if (!measure || measure.voices[atVi]) return atVi;
      if (atVi !== measure.voices.length) return measure.voices.length - 1;
      this.history.do({ type: 'insertVoice', partId: part.id, mi: atMi, vi: atVi });
      return atVi;
    };

    if (elementDuration(element).gt(capacity)) {
      const fit = largestThatFits(capacity, element.dots || 0);
      if (!fit) return null;
      element.dur = fit.dur;
      element.dots = fit.dots;
    }

    const needed = elementDuration(element);
    // The voice has to exist before the bar can be asked whether it has room.
    if (!part.measures[mi] || !part.measures[mi].voices[vi]) {
      this.history.transact(() => {
        const madeVi = ensureVoice(mi, vi);
        this.history.do({
          type: 'insertElement', partId: part.id, mi, vi: madeVi, index: 0, element,
        });
      });
      return { mi, vi, index: 0, spilled: false, added: false };
    }
    const targetMi = findBarWithRoom(this.score, part, mi, vi, needed);

    if (targetMi === -1) {
      // Nothing downstream has room, so the score grows by one bar. Both ops
      // are one undo step; indices are worked out before either applies.
      const newMi = part.measures.length;
      this.history.transact(() => {
        this.history.do({ type: 'insertMeasure', index: newMi });
        for(let v=1;v<=vi;v++)this.history.do({type:'insertVoice',partId:part.id,mi:newMi,vi:v});
        this.history.do({
          type: 'insertElement', partId: part.id, mi: newMi, vi, index: 0, element,
        });
      });
      return { mi: newMi, vi, index: 0, spilled: true, added: true };
    }

    const spilled = targetMi !== mi;
    if (spilled && !part.measures[targetMi].voices[vi]) {
      this.history.transact(() => {
        const madeVi = ensureVoice(targetMi, vi);
        this.history.do({
          type: 'insertElement', partId: part.id, mi: targetMi, vi: madeVi, index: 0, element,
        });
      });
      return { mi: targetMi, vi, index: 0, spilled: true, added: false };
    }

    const targetIndex = spilled
      ? part.measures[targetMi].voices[vi].elements.length
      : index;

    this.history.do({
      type: 'insertElement', partId: part.id, mi: targetMi, vi, index: targetIndex, element,
    });
    return { mi: targetMi, vi, index: targetIndex, spilled, added: false };
  }

  /// Which voice new notes go into on the active staff. A second voice is what
  /// puts soprano and alto on one staff, each with its own stems.
  setActiveVoice(vi) {
    this.activeVoice = Math.max(0, Math.min(3, Math.round(vi)));
    this.selection = null;
    this.refreshHighlight();
    this.onStateChange(this);
  }

  /// How many voices the active part uses anywhere, so the UI can show them.
  get voiceCount() {
    const part = this.score.parts.find((p) => p.id === this.activePartId) || this.score.parts[0];
    if (!part) return 1;
    return part.measures.reduce((most, m) => Math.max(most, m.voices.length), 1);
  }

  /// What a bar still has room for, used by the palette to stay honest.
  roomHere(part, mi, vi) { return roomInBar(this.score, part, mi, vi); }

  // --- selection ---------------------------------------------------------

  select(id) {
    this.fresh=null;
    if(id)this.armed.accid=null;
    this.selectedHead = null;
    const head=id && this.container.querySelector('g.chord g.note[data-id="'+cssEscape(id)+'"]');
    if(head) {
      this.selectedHead=id;
      id=head.closest('g.chord').dataset.id;
      this.headParent=id;
    }
    this.selection = id;
    const hit = id ? findElement(this.score, id) : null;
    if (hit) {
      this.activePartId = hit.part.id;
      this.activeVoice = hit.vi;
      // Keep the palette showing what the selected note actually is.
      this.armed.dur = hit.element.dur;
      this.armed.dots = hit.element.dots || 0;
      this.armed.rest = hit.element.kind === 'rest';
    }
    this.refreshHighlight();
    this.onStateChange(this);
  }

  refreshHighlight() {
    this.container.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
    if (!this.selection) return;
    const el = this.container.querySelector(`[data-id="${cssEscape(this.headParent===this.selection && this.selectedHead || this.selection)}"]`);
    if (el) {
      el.classList.add('is-selected');
      scrollIntoViewIfNeeded(el, this.container);
    }
  }

  moveSelection(delta, { singable = false } = {}) {
    // `singable` walks only what can carry a word, so typing lyrics steps over
    // rests instead of stalling on them.
    const flat = [];
    let current = -1;
    for (const part of this.score.parts) {
      for (let mi = 0; mi < part.measures.length; mi++) {
        for (let vi = 0; vi < part.measures[mi].voices.length; vi++) {
          if (vi !== this.activeVoice) continue;
          for (const el of part.measures[mi].voices[vi].elements) {
            // The selected element is the anchor even when it is being skipped.
            if (el.id === this.selection) current = flat.length;
            if (singable && el.kind === 'rest') continue;
            flat.push(el.id);
          }
        }
      }
    }
    if (!flat.length) return;
    const at = flat.indexOf(this.selection);
    const from = at !== -1 ? at : (current !== -1 ? current - (delta > 0 ? 1 : 0) : -1);
    const next = from === -1
      ? (delta > 0 ? 0 : flat.length - 1)
      : clamp(from + delta, 0, flat.length - 1);
    this.select(flat[next]);
  }

  // --- lyrics ------------------------------------------------------------

  /// Which verse row typing goes into. Verses are 1-based, as they are sung.
  setLyricVerse(verse) {
    this.lyricVerse = Math.max(1, Math.min(8, Math.round(verse)));
    this.onStateChange(this);
  }

  /// The syllable currently under the cursor, for the entry field to show.
  get currentSyl() {
    if (!this.selection) return null;
    const hit = findElement(this.score, this.selection);
    if (!hit || hit.element.kind === 'rest') return null;
    return sylAt(hit.element, this.lyricVerse);
  }

  /// Write one syllable and step to the next note. `con` says how this
  /// syllable joins what follows: '' ends a word, 'd' hyphenates into the next
  /// syllable, 'u' holds an extender line across the notes that follow.
  setSyllable(text, con = '', { advance = true, elementId = null, verse = null } = {}) {
    const body = (text || '').trim();
    const target = elementId || this.selection;
    if (!target) return false;
    const hit = findElement(this.score, target);
    if (!hit || hit.element.kind === 'rest') return false;
    const n = verse || this.lyricVerse;

    this.history.do({
      type: 'patchElement',
      elementId: target,
      patch: { lyrics: withSyl(hit.element, n, body ? { text: body, con } : null) },
    });
    this.render();
    if (advance) this.moveSelection(1, { singable: true });
    return true;
  }

  /// Clear the syllable under the cursor without moving.
  clearSyllable() {
    return this.setSyllable('', '', { advance: false });
  }

  /// Walk to the next or previous note that can hold a word.
  stepLyric(delta) {
    this.moveSelection(delta, { singable: true });
  }

  // --- edits -------------------------------------------------------------

  withSelected(fn) {
    if (!this.selection) return false;
    const hit = findElement(this.score, this.selection);
    if (!hit) return false;
    fn(hit);
    this.render();
    return true;
  }

  setDuration(dur) {
    this.armed.dur = dur;
    if(this.replacing || (this.fresh && this.selection===this.fresh && !this.armed.chord)){
      this.onStateChange(this);return;
    }
    this.withSelected(({ element, part, mi, vi }) => {
      // Room in the bar as it would be with this note taken out of it.
      const room = roomInBar(this.score, part, mi, vi).add(elementDuration(element));
      let next = dur;
      if (durationToRational(dur, element.dots || 0).gt(room)) {
        const fit = largestThatFits(room, element.dots || 0);
        if (!fit) return;
        next = fit.dur;
        this.onPlacement({ clamped: true, dur: next });
      }
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { dur: next } });
    });
    this.onStateChange(this);
  }

  toggleDot() {
    this.armed.dots = this.armed.dots ? 0 : 1;
    if(this.replacing || (this.fresh && this.selection===this.fresh && !this.armed.chord)){
      this.onStateChange(this);return;
    }
    this.withSelected(({ element, part, mi, vi }) => {
      const dots = element.dots ? 0 : 1;
      if (dots) {
        const room = roomInBar(this.score, part, mi, vi).add(elementDuration(element));
        if (durationToRational(element.dur, 1).gt(room)) {
          this.onPlacement({ blocked: 'dot' });
          return;
        }
      }
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { dots } });
    });
    this.onStateChange(this);
  }

  // A fresh entry leaves the cursor ready for the next note. An explicit
  // tap edits that note, including an individual pitch inside a chord.
  accidentalTarget() {
    if(this.replacing || !this.selection || this.selection===this.fresh)return null;
    const element=findElement(this.score,this.selection)?.element;
    if(element?.kind==='note')return {element,note:element};
    if(element?.kind==='chord' && element.id===this.headParent){
      const note=element.notes.find(n=>n.id===this.selectedHead);
      if(note)return {element,note};
    }
    return null;
  }

  get activeAccidental() {
    const target=this.accidentalTarget();
    return (target?target.note.accid:this.armed.accid)||null;
  }

  setAccidental(accid) {
    const current=this.activeAccidental;
    const next=!accid||current===accid?null:accid;
    const target=this.accidentalTarget();
    if(!target){
      this.armed.accid=next;
      this.onStateChange(this);
      return;
    }
    this.armed.accid=null;
    if(current===next){this.onStateChange(this);return;}
    const {element,note}=target;
    const patch=element.kind==='note'?{accid:next}:
      {notes:element.notes.map(n=>n.id===note.id?{...n,accid:next}:n)};
    this.history.do({type:'patchElement',elementId:element.id,patch});
    this.render();
    this.refreshHighlight();
  }

  setRestMode(on) {
    if(on)this.cancelReplace?.();
    this.armed.rest = on;
    if (on) this.armed.chord = false;
    this.onStateChange(this);
  }

  /// In chord mode a tap stacks another notehead onto the selected element
  /// instead of inserting a new one along the bar. A rest cannot be stacked,
  /// so the two modes are mutually exclusive.
  setChordMode(on) {
    if(on)this.cancelReplace?.();
    this.armed.chord = on;
    if (on) this.armed.rest = false;
    this.onStateChange(this);
  }

  /// Add a notehead to an element, turning a note into a chord or growing one
  /// that already exists. Returns the resulting element's id, or null when
  /// there was nothing to add to.
  addToChord(targetId, pname, oct, accid = null) {
    const hit = targetId ? findElement(this.score, targetId) : null;
    if (!hit || hit.element.kind === 'rest') return null;

    const el = hit.element;
    const existing = el.kind === 'chord'
      ? el.notes
      : [{ pname: el.pname, oct: el.oct, accid: el.accid, id: el.id }];

    // The same pitch twice is one notehead, not two.
    if (existing.some((n) => n.pname === pname && n.oct === oct)) return el.id;

    const notes = [...existing.map((n) => ({ ...n })), { pname, oct, accid }];
    notes.sort((a, b) => diatonicIndex(a.pname, a.oct) - diatonicIndex(b.pname, b.oct));

    if (el.kind === 'chord') {
      // Each notehead keeps its own id: Verovio's timemap reports a chord one
      // note at a time, so a head without an id would draw but never sound.
      const withIds = notes.map((n) => ({ ...n, id: n.id || newId('cn') }));
      this.history.do({ type: 'patchElement', elementId: el.id, patch: { notes: withIds } });
      this.render();
      return el.id;
    }

    // A note becomes a chord: one op out, one op in, as a single undo step.
    const chord = makeChord({ notes, dur: el.dur, dots: el.dots });
    if(el.beam) chord.beam=el.beam;
    chord.tie = el.tie;
    chord.artic = el.artic;
    chord.ornament = el.ornament;
    chord.fermata = el.fermata;
    chord.dynam = el.dynam;
    chord.hairpin = el.hairpin;
    chord.slur = el.slur;
    chord.tuplet = el.tuplet;
    chord.lyrics = el.lyrics;

    const { part, mi, vi, ei } = hit;
    this.history.transact(() => {
      this.history.do({ type: 'removeElement', partId: part.id, mi, vi, index: ei });
      this.history.do({
        type: 'insertElement', partId: part.id, mi, vi, index: ei, element: chord,
      });
    });
    this.selection = chord.id;
    this.render();
    return chord.id;
  }

  transposeSelection(steps) {
    this.withSelected(({ element }) => {
      if (element.kind === 'note') {
        const index = clamp(diatonicIndex(element.pname, element.oct) + steps, MIN_INDEX, MAX_INDEX);
        const { pname, oct } = fromDiatonicIndex(index);
        this.history.do({ type: 'patchElement', elementId: element.id, patch: { pname, oct } });
      } else if (element.kind === 'chord') {
        const notes = element.notes.map((n) => {
          const index = clamp(diatonicIndex(n.pname, n.oct) + steps, MIN_INDEX, MAX_INDEX);
          return { ...n, ...fromDiatonicIndex(index) };
        });
        this.history.do({ type: 'patchElement', elementId: element.id, patch: { notes } });
      }
    });
  }

  toggleTie() {
    this.withSelected(({ element }) => {
      const next = element.tie === 'i' ? null : 'i';
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { tie: next } });
    });
  }

  /// Remove several elements as one undo step. Used by the scribble gesture,
  /// which can cross a whole bar. Removals are emitted highest-index-first so
  /// that each one is still valid when the one before it has applied.
  deleteElements(ids) {
    const found = [];
    for (const id of new Set(ids)) {
      const hit = findElement(this.score, id);
      if (hit) found.push(hit);
    }
    if (!found.length) return 0;

    found.sort((a, b) => (
      a.part.id !== b.part.id ? (a.part.id < b.part.id ? -1 : 1)
        : b.mi - a.mi || b.vi - a.vi || b.ei - a.ei
    ));

    this.history.transact(() => {
      for (const { part, mi, vi, ei } of found) {
        this.history.do({ type: 'removeElement', partId: part.id, mi, vi, index: ei });
      }
    });

    if (found.some((h) => h.element.id === this.selection)) this.selection = null;
    this.render();
    return found.length;
  }

  deleteSelection() {
    if (!this.selection) return;
    const hit = findElement(this.score, this.selection);
    if (!hit) return;
    const { part, mi, vi, ei } = hit;
    const chord=hit.element;
    if(chord.kind==='chord' && chord.notes.some(n=>n.id===this.selectedHead) && chord.notes.length>1){
      const notes=chord.notes.filter(n=>n.id!==this.selectedHead);
      const element={...chord,notes};
      if(notes.length===1){
        Object.assign(element,notes[0],{kind:'note',id:chord.id});
        delete element.notes;
      }
      this.history.transact(()=>{
        this.history.do({type:'removeElement',partId:part.id,mi,vi,index:ei});
        this.history.do({type:'insertElement',partId:part.id,mi,vi,index:ei,element});
      });
      this.selectedHead=null;
      this.selection=null;
      this.render();
      return;
    }
    this.history.do({ type: 'removeElement', partId: part.id, mi, vi, index: ei });
    this.selection = null;
    this.render();
  }

  insertRestAtCursor() {
    const part = this.score.parts.find((p) => p.id === this.activePartId) || this.score.parts[0];
    let mi = 0; let index = 0;
    const hit = this.selection ? findElement(this.score, this.selection) : null;
    if (hit) { mi = hit.mi; index = hit.ei + 1; }
    else { mi = part.measures.length - 1; index = part.measures[mi].voices[this.activeVoice].elements.length; }

    const element = makeRest({ dur: this.armed.dur, dots: this.armed.dots });
    const placed = this.placeElement(part, mi, this.activeVoice, index, element);
    if (!placed) return;
    this.selection = element.id;
    this.render();
    if (placed.spilled) this.onPlacement({ spilled: true, added: placed.added, bar: placed.mi + 1 });
  }

  addMeasure() {
    this.history.do({ type: 'insertMeasure', index: this.score.parts[0].measures.length });
    this.render();
  }

  removeLastMeasure() {
    const n = this.score.parts[0].measures.length;
    if (n <= 1) return;
    this.history.do({ type: 'removeMeasure', index: n - 1 });
    this.selection = null;
    this.render();
  }

  // --- score-wide settings, i.e. bar 1 ------------------------------------

  setMeter(count, unit) {
    this.history.do({ type: 'patchScoreDef', patch: { meterCount: count, meterUnit: unit } });
    this.render();
  }

  setKeySig(fifths) {
    this.history.do({ type: 'patchScoreDef', patch: { keySig: fifths } });
    this.render();
  }

  setTempo(bpm) {
    this.history.do({ type: 'patchScoreDef', patch: { tempo: bpm } });
    this.render();
  }

  // --- changes at a bar ----------------------------------------------------
  // Each of these holds from that bar until the next change of its kind, the
  // way every notation program works. Setting one at bar 1 changes the score
  // default instead, so the opening signature stays in one place.

  /// The bar the inspector is pointed at: wherever the selection is, else 0.
  get focusBar() {
    if (this.selection) {
      const hit = findElement(this.score, this.selection);
      if (hit) return hit.mi;
    }
    return Math.min(this.focusedBar || 0,this.score.parts[0].measures.length-1);
  }

  setFocusBar(mi) {
    this.focusedBar = Math.max(0, Math.min(mi, this.score.parts[0].measures.length - 1));
    this.onStateChange(this);
  }

  setMeterAt(mi, count, unit) {
    if (mi === 0) return this.setMeter(count, unit);
    this.history.do({ type: 'patchMeasure', mi, patch: { meter: { count, unit } } });
    this.render();
    return undefined;
  }

  clearMeterAt(mi) {
    if (mi === 0) return;
    this.history.do({ type: 'patchMeasure', mi, patch: { meter: null } });
    this.render();
  }

  setKeySigAt(mi, fifths) {
    if (mi === 0) return this.setKeySig(fifths);
    this.history.do({ type: 'patchMeasure', mi, patch: { keySig: fifths } });
    this.render();
    return undefined;
  }

  clearKeySigAt(mi) {
    if (mi === 0) return;
    this.history.do({ type: 'patchMeasure', mi, patch: { keySig: null } });
    this.render();
  }

  setTempoAt(mi, bpm, text = '') {
    if (mi === 0) return this.setTempo(bpm);
    this.history.do({ type: 'patchMeasure', mi, patch: { tempo: { bpm, text } } });
    this.render();
    return undefined;
  }

  clearTempoAt(mi) {
    if (mi === 0) return;
    this.history.do({ type: 'patchMeasure', mi, patch: { tempo: null } });
    this.render();
  }

  /// A clef change belongs to one staff, unlike the others.
  setClefAt(partId, mi, clef) {
    if (mi === 0) return this.setClef(partId, clef);
    this.history.do({ type: 'patchPartMeasure', partId, mi, patch: { clef } });
    this.render();
    return undefined;
  }

  clearClefAt(partId, mi) {
    if (mi === 0) return;
    this.history.do({ type: 'patchPartMeasure', partId, mi, patch: { clef: null } });
    this.render();
  }

  setTitle(title) {
    this.history.do({ type: 'patchScore', patch: { title } });
    this.render();
  }

  setClef(partId, clef) {
    if (!CLEFS[clef]) return;
    this.history.do({ type: 'patchPart', partId, patch: { clef } });
    this.render();
  }

  // --- staves -------------------------------------------------------------

  /// Adds a staff after the one being written in, with the same number of bars
  /// as everything else so the score stays square.
  addPart(preset = {}) {
    const at = this.score.parts.findIndex((p) => p.id === this.activePartId);
    const index = at === -1 ? this.score.parts.length : at + 1;
    const part = makePartLike(this.score, preset);

    this.history.do({ type: 'insertPart', index, part });
    this.activePartId = part.id;
    this.selection = null;
    this.render();
    return part;
  }

  removePart(partId) {
    if (this.score.parts.length <= 1) return false;
    const index = this.score.parts.findIndex((p) => p.id === partId);
    if (index === -1) return false;

    this.history.do({ type: 'removePart', index });
    if (this.activePartId === partId) {
      this.activePartId = this.score.parts[Math.max(0, index - 1)].id;
    }
    this.selection = null;
    this.render();
    return true;
  }

  updatePart(partId, patch) {
    this.history.do({ type: 'patchPart', partId, patch });
    this.render();
  }

  movePart(partId, delta) {
    const from = this.score.parts.findIndex((p) => p.id === partId);
    if (from === -1) return;
    const to = clamp(from + delta, 0, this.score.parts.length - 1);
    if (to === from) return;
    this.history.do({ type: 'movePart', from, to });
    this.render();
  }

  setActivePart(partId) {
    if (!this.score.parts.some((p) => p.id === partId)) return;
    this.activePartId = partId;
    this.selection = null;
    this.refreshHighlight();
    this.onStateChange(this);
  }

  /// Swaps the whole score for a fresh one from a template. History is reset
  /// rather than kept: undoing across a different set of staves is nonsense.
  replaceScore(score) {
    this.history.score = score;
    this.history.past.length = 0;
    this.history.future.length = 0;
    this.selection = null;
    this.activePartId = score.parts[0].id;
    this.activeVoice = 0;
    this.render();
  }

  // --- markings ------------------------------------------------------------
  // All of these hang off the selected note. Each is a toggle: pressing the
  // same one again takes it off, which is what people expect from a palette.

  toggleArtic(name) {
    this.withSelected(({ element }) => {
      const list = Array.isArray(element.artic) ? element.artic : [];
      const artic = list.includes(name) ? list.filter((a) => a !== name) : [...list, name];
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { artic } });
    });
  }

  setOrnament(name) {
    this.withSelected(({ element }) => {
      const ornament = element.ornament === name ? null : name;
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { ornament } });
    });
  }

  toggleFermata() {
    this.withSelected(({ element }) => {
      this.history.do({
        type: 'patchElement', elementId: element.id, patch: { fermata: !element.fermata },
      });
    });
  }

  setDynamic(name) {
    this.withSelected(({ element }) => {
      const dynam = element.dynam === name ? null : name;
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { dynam } });
    });
  }

  setHairpin(form) {
    this.withSelected(({ element }) => {
      const hairpin = element.hairpin === form ? null : form;
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { hairpin } });
    });
  }

  toggleSlur() {
    this.withSelected(({ element }) => {
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { slur: !element.slur, slurEnd:null } });
    });
  }

  toggleGrace() {
    this.withSelected(({ element }) => {
      const grace = element.grace ? null : 'acc';
      this.history.do({ type: 'patchElement', elementId: element.id, patch: { grace } });
    });
  }

  /// Turns the selected note and the next ones into a tuplet. Three in the
  /// time of two by default; the notes shrink, so a bar can never overflow
  /// as a result.
  makeTuplet(num = 3, numbase = 2) {
    if (!this.selection) return false;
    const hit = findElement(this.score, this.selection);
    if (!hit) return false;

    const voice = hit.part.measures[hit.mi].voices[hit.vi];
    const members = voice.elements.slice(hit.ei, hit.ei + num);

    if (members.length < num) {
      this.onPlacement({ blocked: 'tuplet', need: num });
      return false;
    }
    if (members.some((el) => el.tuplet)) {
      // Pressing it again on an existing tuplet takes it apart.
      this.history.transact(() => {
        for (const el of members) {
          this.history.do({ type: 'patchElement', elementId: el.id, patch: { tuplet: null } });
        }
      });
      this.render();
      return true;
    }

    const tuplet = { id: `t${Date.now().toString(36)}`, num, numbase };
    this.history.transact(() => {
      for (const el of members) {
        this.history.do({ type: 'patchElement', elementId: el.id, patch: { tuplet: { ...tuplet } } });
      }
    });
    this.render();
    return true;
  }

  // --- bar text and barlines ------------------------------------------------

  setBarlineAt(mi, barline) {
    this.history.do({ type: 'patchMeasure', mi, patch: { barline } });
    this.render();
  }

  setRehAt(mi, reh) {
    this.history.do({ type: 'patchMeasure', mi, patch: { reh } });
    this.render();
  }

  setDirAt(mi, dir) {
    this.history.do({ type: 'patchMeasure', mi, patch: { dir } });
    this.render();
  }

  /// What the selected note currently carries, for lighting up the palette.
  get selectedMarkings() {
    if (!this.selection) return null;
    const hit = findElement(this.score, this.selection);
    return hit ? hit.element : null;
  }

  // --- playback highlight -------------------------------------------------

  setPlayingIds(ids) {
    this.container.querySelectorAll('.is-playing').forEach((el) => el.classList.remove('is-playing'));
    this.playingIds = new Set(ids || []);
    let first = null;
    for (const id of this.playingIds) {
      const el = this.container.querySelector(`[data-id="${cssEscape(id)}"]`);
      if (el) { el.classList.add('is-playing'); if (!first) first = el; }
    }
    if (first) scrollIntoViewIfNeeded(first, this.container);
  }
}

// --- helpers --------------------------------------------------------------

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}

function scrollIntoViewIfNeeded(el, container) {
  let box;
  try { box = el.getBoundingClientRect(); } catch (_) { return; }
  const view = container.getBoundingClientRect();
  if (box.top < view.top + 40 || box.bottom > view.bottom - 40) {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}
