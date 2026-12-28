import {setupPDF} from './ui/pdf.js';
import { setupPractice, practiceExample } from './ui/practice.js';
import { setupWorkspace } from './ui/workspace.js';
import { setupPencil } from './ink/pencil.js';
// Wiring. Everything that touches the score goes through the editor, which
// goes through the history, which goes through the operation log.

import {
  makeScore, cloneScore, midiOf, CLEFS, staffRuns, meterAt, keySigAt, clefAt,
  ARTICULATIONS, ORNAMENTS, DYNAMICS, BARLINES,
} from './model/score.js';
import { TEMPLATES, INSTRUMENT_PRESETS, SOUNDS, templateById } from './model/templates.js';
import { History } from './model/history.js';
import { Editor } from './ui/editor.js';
import { Playback, soundingShift } from './audio/playback.js';
import { scoreToMusicXML, musicXmlToScore } from './render/musicxml.js';
import { readMxl, looksCompressed } from './render/mxl.js';
import { scoreToMei } from './render/mei.js';

const DURATIONS = [1, 2, 4, 8, 16, 32, 64];
const STORE_KEY = 'notawrite.score.v1';
const DEVICE_KEY = 'notawrite.device.v1';

// Same origin on the web. The native shell injects an absolute URL here so a
// bundled build can still reach the Cloudflare API; empty means local only.
const API_BASE = (typeof window !== 'undefined' && window.NOTAWRITE_API_BASE) || '';
const api = (path) => `${API_BASE}${path}`;

const $ = (sel) => document.querySelector(sel);
const sheet = $('#sheet');

let editor;
let playback;
let history;
let cursorFrames = [];
let workspace, practice, pdf;

// --- boot -----------------------------------------------------------------

async function boot() {
  const score = loadLocal() || makeScore({ title: 'Untitled' });
  history = new History(score);
  playback = new Playback();

  editor = new Editor({
    container: sheet,
    history,
    onStateChange: syncChrome,
  });

  history.onChange(() => { saveLocalSoon(); syncChrome(); });

  // The editor enforces the bar length; this is how it tells the person.
  editor.onPlacement = (info) => {
    if (!info) return;
    if (info.blocked === 'voice') toast('Add a note in the previous voice first');
    else if (info.blocked === 'tuplet') toast(`A triplet needs ${info.need} notes in a row`, 2400);
    else if (info.blocked === 'dot') toast('A dot would overflow the bar', 2200);
    else if (info.clamped) toast(`Bar was full — shortened to fit`, 2200);
    else if (info.added) toast('Bar was full — added a bar', 2000);
    else if (info.spilled) toast(`Bar was full — moved to bar ${info.bar}`, 2000);
  };

  buildDurationPads();
  $('.pal--durations').insertAdjacentHTML('beforeend','<button class="pad" id="shortValues" aria-expanded="false" title="Show or hide 32nd and 64th notes">More</button>');
  buildStavePickers();
  buildBarPickers();
  buildDynamicPads();
  wireTabs();
  wireLyrics();
  wireVoices();
  wireNoteMoves();
  wireFileDrop();
  wireChrome();
  wireStaves();
  wireBarInspector();
  wireKeyboard();
  wirePlayback();
  wireStudio();

  try {
    await editor.init();
  } catch (err) {
    sheet.innerHTML = `<p class="render-error">Could not start the engraver.<br>${err.message}</p>`;
    return;
  }

  syncChrome();
  registerServiceWorker();
  showBuild();

  // A handle for the console, and for anything that wants to drive the editor.
  const ink = setupPencil(editor, toast);
  window.notaWrite = { ink, editor, history, playback, toast };
  workspace = setupWorkspace(editor, playback, ink, toast, togglePlay);
  workspace.sync();
  pdf=setupPDF({ink,toast,api,switchScore,download,safeName,stop:()=>{playback.stop();setPlayButton(false);}});
  practice = setupPractice(editor,playback,ink,togglePlay,toast);
}


// --- palette --------------------------------------------------------------

function noteIcon(dur) {
  const filled = dur >= 4;
  const stem = dur >= 2;
  const flags = dur >= 8 ? Math.log2(dur) - 2 : 0;
  const parts = [
    `<ellipse cx="8.5" cy="22" rx="6" ry="4.4" transform="rotate(-22 8.5 22)"
      fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7"/>`,
  ];
  if (stem) parts.push('<path d="M14.1 21.6V5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/>');
  for (let i = 0; i < flags; i++) {
    const y = 5 + i * 5.2;
    parts.push(`<path d="M14.1 ${y}c4.2 1.7 5.8 4.6 4.7 7.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`);
  }
  return `<svg viewBox="0 0 24 30" class="pad__svg" aria-hidden="true">${parts.join('')}</svg>`;
}

const DURATION_NAMES = {
  1: 'Whole', 2: 'Half', 4: 'Quarter', 8: 'Eighth',
  16: 'Sixteenth', 32: 'Thirty-second', 64: 'Sixty-fourth',
};

function buildDurationPads() {
  const host = $('.pal--durations');
  host.innerHTML = DURATIONS.map((dur, i) => (
    `<button class="pad" data-dur="${dur}" title="${DURATION_NAMES[dur]} note (${i + 1})"
       aria-label="${DURATION_NAMES[dur]} note">${noteIcon(dur)}<span>${dur<16?DURATION_NAMES[dur]:dur+(dur===32?'nd':'th')}</span></button>`
  )).join('');
}

// --- tabs -----------------------------------------------------------------

function wireTabs() {
  const tabs = [...document.querySelectorAll('.tab')];
  const panels = [...document.querySelectorAll('.tabpanel')];

  const show = (name) => {
    for (const tab of tabs) {
      const on = tab.dataset.tab === name;
      tab.classList.toggle('is-on', on);
      tab.setAttribute('aria-selected', String(on));
    }
    for (const panel of panels) {
      const on = panel.dataset.panel === name;
      panel.hidden = !on;
      panel.classList.toggle('is-on', on);
    }
  };

  for (const tab of tabs) tab.addEventListener('click', () => show(tab.dataset.tab));
  window.showTab = show;
}

// --- bar inspector --------------------------------------------------------

const METERS = ['4/4', '3/4', '2/4', '6/8', '9/8', '12/8', '2/2', '5/4', '7/8', '3/8', '5/8'];
const KEY_NAMES = {
  '-7': 'C♭ major / A♭ minor', '-6': 'G♭ major / E♭ minor', '-5': 'D♭ major / B♭ minor',
  '-4': 'A♭ major / F minor', '-3': 'E♭ major / C minor', '-2': 'B♭ major / G minor',
  '-1': 'F major / D minor', 0: 'C major / A minor', 1: 'G major / E minor',
  2: 'D major / B minor', 3: 'A major / F♯ minor', 4: 'E major / C♯ minor',
  5: 'B major / G♯ minor', 6: 'F♯ major / D♯ minor', 7: 'C♯ major / A♯ minor',
};

function buildDynamicPads() {
  $('.pal--dyn').innerHTML = DYNAMICS
    .map((d) => `<button class="pad" data-dynam="${d}" title="${d}">${d}</button>`).join('');
}

function buildBarPickers() {
  // "No change" only means anything after bar 1; bar 1 always states the score's
  // opening signature.
  const keep = '<option value="">No change here</option>';
  $('#bar-meter').innerHTML = keep + METERS.map((m) => `<option value="${m}">${m}</option>`).join('');
  $('#bar-key').innerHTML = keep + Object.entries(KEY_NAMES)
    .map(([f, name]) => `<option value="${f}">${name}</option>`).join('');
  $('#bar-clef').innerHTML = keep + Object.entries(CLEFS)
    .map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('');
  $('#bar-barline').innerHTML = Object.entries(BARLINES)
    .map(([k, label]) => `<option value="${k}">${label}</option>`).join('');
}

function focusedPart() {
  const score = history.score;
  return score.parts.find((p) => p.id === editor.activePartId) || score.parts[0];
}

function syncBarInspector() {
  const score = history.score;
  const mi = editor.focusBar;
  const part = focusedPart();
  const measure = part.measures[mi];
  if (!measure) return;

  const first = mi === 0;
  $('#bar-number').textContent = String(mi + 1);
  $('#bar-barline').value = measure.barline || '';
  if (document.activeElement !== $('#bar-reh')) $('#bar-reh').value = measure.reh || '';
  if (document.activeElement !== $('#bar-dir')) $('#bar-dir').value = measure.dir || '';

  const meterSel = $('#bar-meter');
  const keySel = $('#bar-key');
  const clefSel = $('#bar-clef');

  // Bar 1 has no "no change" option: it is where the score's own signature lives.
  for (const sel of [meterSel, keySel, clefSel]) {
    const blank = sel.querySelector('option[value=""]');
    if (blank) blank.disabled = first;
  }

  if (first) {
    meterSel.value = `${score.scoreDef.meterCount}/${score.scoreDef.meterUnit}`;
    keySel.value = String(score.scoreDef.keySig);
    clefSel.value = part.clef;
  } else {
    meterSel.value = measure.meter ? `${measure.meter.count}/${measure.meter.unit}` : '';
    keySel.value = measure.keySig === null || measure.keySig === undefined ? '' : String(measure.keySig);
    clefSel.value = measure.clef || '';
  }

  const tempoInput = $('#bar-tempo');
  const tempoText = $('#bar-tempo-text');
  if (document.activeElement !== tempoInput) {
    tempoInput.value = first ? score.scoreDef.tempo : (measure.tempo ? measure.tempo.bpm : '');
  }
  if (document.activeElement !== tempoText) {
    tempoText.value = first ? '' : (measure.tempo && measure.tempo.text) || '';
  }

  // What is actually sounding here, when this bar sets nothing itself.
  const inForce = meterAt(score, part, mi);
  meterSel.title = `In force here: ${inForce.count}/${inForce.unit}, `
    + `${KEY_NAMES[String(keySigAt(score, part, mi))] || ''}, ${clefAt(part, mi)}`;

  $('[data-action="remove-bar-here"]').disabled = part.measures.length <= 1;
  $('[data-action="bar-prev"]').disabled = mi === 0;
  $('[data-action="bar-next"]').disabled = mi >= part.measures.length - 1;
}

function wireBarInspector() {
  $('#bar-meter').addEventListener('change', (e) => {
    const mi = editor.focusBar;
    if (!e.target.value) { editor.clearMeterAt(mi); return; }
    const [count, unit] = e.target.value.split('/').map(Number);
    editor.setMeterAt(mi, count, unit);
  });

  $('#bar-key').addEventListener('change', (e) => {
    const mi = editor.focusBar;
    if (e.target.value === '') editor.clearKeySigAt(mi);
    else editor.setKeySigAt(mi, Number(e.target.value));
  });

  $('#bar-clef').addEventListener('change', (e) => {
    const mi = editor.focusBar;
    const part = focusedPart();
    if (!e.target.value) editor.clearClefAt(part.id, mi);
    else editor.setClefAt(part.id, mi, e.target.value);
  });

  const applyTempo = () => {
    const mi = editor.focusBar;
    const bpm = Number($('#bar-tempo').value);
    const text = $('#bar-tempo-text').value.trim();
    if (!bpm) { editor.clearTempoAt(mi); return; }
    editor.setTempoAt(mi, Math.min(300, Math.max(20, bpm)), text);
  };
  $('#bar-tempo').addEventListener('change', applyTempo);
  $('#bar-tempo-text').addEventListener('change', applyTempo);

  $('#bar-barline').addEventListener('change', (e) => editor.setBarlineAt(editor.focusBar, e.target.value));
  $('#bar-reh').addEventListener('change', (e) => editor.setRehAt(editor.focusBar, e.target.value.trim()));
  $('#bar-dir').addEventListener('change', (e) => editor.setDirAt(editor.focusBar, e.target.value.trim()));

  // Tapping a signature in the score opens the Measures tab on that bar.
  editor.onInspect = () => {
    if (window.showTab) window.showTab('measures');
    syncBarInspector();
  };
}

// --- staves ---------------------------------------------------------------

function buildStavePickers() {
  $('#instrument').innerHTML = INSTRUMENT_PRESETS
    .map((p, i) => `<option value="${i}">${p.name}</option>`).join('');

  $('#template').innerHTML = TEMPLATES
    .map((t) => `<option value="${t.id}">${t.name} — ${t.detail}</option>`).join('');
}

const CLEF_OPTIONS = Object.entries(CLEFS)
  .map(([key, c]) => `<option value="${key}">${c.label}</option>`).join('');
const SOUND_OPTIONS = SOUNDS
  .map((s) => `<option value="${s}">${s[0].toUpperCase()}${s.slice(1)}</option>`).join('');

// Rebuilding the list steals focus from whatever is being typed, so it only
// happens when the staves themselves change - otherwise values are updated.
let staveSignature = '';

function renderStaveList() {
  const score = history.score;
  const signature = score.parts.map((p) => `${p.id}:${p.groupId || ''}`).join('|');
  const list = $('#stave-list');

  if (signature !== staveSignature) {
    staveSignature = signature;
    const runs = staffRuns(score);
    const rows = [];

    for (const run of runs) {
      run.parts.forEach((part, indexInRun) => {
        const badge = run.group && indexInRun === 0
          ? `<li class="stave__group">${run.group.symbol === 'brace' ? 'Braced' : 'Bracketed'}${run.group.label ? ` · ${escapeHtml(run.group.label)}` : ''}</li>`
          : '';
        rows.push(badge);
        rows.push(`
          <li class="stave" data-part="${part.id}">
            <input class="stave__name" type="text" value="${escapeHtml(part.name)}"
                   placeholder="Unnamed staff" aria-label="Staff name" spellcheck="false">
            <select class="stave__clef" aria-label="Clef">${CLEF_OPTIONS}</select>
            <select class="stave__sound" aria-label="Sound">${SOUND_OPTIONS}</select>
            <span class="stave__tools">
              <button class="stave__btn" data-move="-1" title="Move up" aria-label="Move up">↑</button>
              <button class="stave__btn" data-move="1" title="Move down" aria-label="Move down">↓</button>
              <button class="stave__btn stave__btn--danger" data-remove title="Remove staff" aria-label="Remove staff">×</button>
            </span>
          </li>`);
      });
    }
    list.innerHTML = rows.join('');
  }

  // Values and active state, refreshed every time.
  for (const row of list.querySelectorAll('.stave')) {
    const part = score.parts.find((p) => p.id === row.dataset.part);
    if (!part) continue;
    row.classList.toggle('is-active', part.id === editor.activePartId);
    const name = row.querySelector('.stave__name');
    if (document.activeElement !== name) name.value = part.name;
    row.querySelector('.stave__clef').value = part.clef;
    row.querySelector('.stave__sound').value = part.sound || 'piano';
    const index = score.parts.indexOf(part);
    row.querySelector('[data-move="-1"]').disabled = index === 0;
    row.querySelector('[data-move="1"]').disabled = index === score.parts.length - 1;
    row.querySelector('[data-remove]').disabled = score.parts.length <= 1;
  }
}

function wireStaves() {
  const list = $('#stave-list');

  list.addEventListener('click', async (e) => {
    const row = e.target.closest('.stave');
    if (!row) return;
    const partId = row.dataset.part;

    const move = e.target.closest('[data-move]');
    if (move) { editor.movePart(partId, Number(move.dataset.move)); return; }

    if (e.target.closest('[data-remove]')) {
      const part = history.score.parts.find((p) => p.id === partId);
      const label = part && part.name ? `"${part.name}"` : 'this staff';
      if (await choose(`Remove ${label} and everything written on it?`, ['Remove staff']) === 0) editor.removePart(partId);
      return;
    }

    if (!e.target.closest('input, select')) editor.setActivePart(partId);
  });

  list.addEventListener('focusin', (e) => {
    const row = e.target.closest('.stave');
    if (row) editor.setActivePart(row.dataset.part);
  });

  list.addEventListener('change', (e) => {
    const row = e.target.closest('.stave');
    if (!row) return;
    const partId = row.dataset.part;

    if (e.target.classList.contains('stave__name')) {
      editor.updatePart(partId, { name: e.target.value });
    } else if (e.target.classList.contains('stave__clef')) {
      editor.updatePart(partId, { clef: e.target.value });
    } else if (e.target.classList.contains('stave__sound')) {
      editor.updatePart(partId, { sound: e.target.value });
    }
  });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// --- chrome ---------------------------------------------------------------

function deleteSelected(){
  const ink=window.notaWrite?.ink;
  if(ink?.current || ink?.strokes.length) return toast('Finish or clear your handwriting before deleting.');
  editor.deleteSelection();
}

function syncChrome() {
  if (!editor) return;
  $('#location').textContent = 'Bar '+(editor.focusBar+1)+' of '+history.score.parts[0].measures.length;
  workspace?.sync();
  const { armed } = editor;
  const writing=document.body.classList.contains('is-writing');
  $('[data-delete]').disabled=!editor.selection;

  document.querySelectorAll('[data-dur]').forEach((pad) => {
    pad.classList.toggle('is-on', !writing && Number(pad.dataset.dur) === armed.dur && !armed.rest);
  });
  $('[data-dot]').classList.toggle('is-on', armed.dots > 0);
  $('[data-rest]').classList.toggle('is-on', armed.rest);
  const chordPad = $('[data-chord]');
  chordPad.classList.toggle('is-on', armed.chord);
  chordPad.setAttribute('aria-pressed', String(armed.chord));
  const accidental=editor.activeAccidental;
  document.querySelectorAll('[data-accid]').forEach((pad) => {
    const active=pad.dataset.accid===(accidental||'none');
    pad.classList.toggle('is-on',active);
    pad.setAttribute('aria-pressed',String(active));
  });

  const marks = editor.selectedMarkings;
  const has = (sel, on) => document.querySelectorAll(sel).forEach((el) => el.classList.toggle('is-on', on(el)));
  has('[data-artic]', (el) => !!marks && Array.isArray(marks.artic) && marks.artic.includes(el.dataset.artic));
  has('[data-orn]', (el) => !!marks && marks.ornament === el.dataset.orn);
  has('[data-dynam]', (el) => !!marks && marks.dynam === el.dataset.dynam);
  has('[data-hairpin]', (el) => !!marks && marks.hairpin === el.dataset.hairpin);
  has('[data-fermata]', () => !!marks && !!marks.fermata);
  has('[data-slur]', () => !!marks && !!marks.slur);
  has('[data-grace]', () => !!marks && !!marks.grace);
  has('[data-tuplet]', () => !!marks && !!marks.tuplet);

  const voicePad = $('[data-voice-cycle]');
  if (voicePad) {
    voicePad.textContent = `V${editor.activeVoice + 1}`;
    voicePad.classList.toggle('is-on', editor.activeVoice > 0);
  }

  const lyricField = $('#lyric-input');
  if (lyricField && document.activeElement !== lyricField) {
    const syl = editor.currentSyl;
    lyricField.value = syl ? syl.text : '';
  }

  // The hint is for an untouched score; once there is music it is in the way.
  const hint = $('#sheet-hint');
  if (hint) {
    const empty = history.score.parts.every(
      (p) => p.measures.every((m) => m.voices.every((v) => v.elements.length === 0)),
    );
    hint.hidden = !empty;
  }

  $('#undo').disabled = !history.canUndo;
  $('#redo').disabled = !history.canRedo;

  const score = history.score;
  if (document.activeElement !== $('#title')) $('#title').value = score.title;
  if (document.activeElement !== $('#composer')) $('#composer').value = score.composer || '';
  if (document.activeElement !== $('#tempo')) $('#tempo').value = score.scoreDef.tempo;
  renderStaveList();
  syncBarInspector();
}

function wireChrome() {
  $('#palette').addEventListener('click', (e) => {
    const pad = e.target.closest('.pad, .btn');
    if (!pad) return;
    const d = pad.dataset;

    if (d.action) return;

    // Marks need something selected; say so rather than failing silently.
    const needsNote = d.artic || d.orn || d.dynam || d.hairpin
      || 'fermata' in d || 'slur' in d || d.tuplet || 'grace' in d;
    if (needsNote && !editor.selection) {
      toast('Select a note first', 1800);
      return;
    }

    if (d.dur) { if(document.body.classList.contains("is-writing"))return; editor.setRestMode(false); editor.setDuration(Number(d.dur)); }
    else if ('dot' in d) editor.toggleDot();
    else if ('tie' in d) editor.toggleTie();
    else if ('slur' in d) editor.toggleSlur();
    else if (d.accid) editor.setAccidental(d.accid==='none'?null:d.accid);
    else if ('rest' in d) editor.setRestMode(!editor.armed.rest);
    else if ('chord' in d) {
      const on = !editor.armed.chord;
      editor.setChordMode(on);
      if (on && !editor.selection) toast('Chord: tap a note first, then tap the pitches to stack');
    }
    else if ('delete' in d) deleteSelected();
    else if (d.artic) editor.toggleArtic(d.artic);
    else if (d.orn) editor.setOrnament(d.orn);
    else if ('fermata' in d) editor.toggleFermata();
    else if (d.dynam) editor.setDynamic(d.dynam);
    else if (d.hairpin) editor.setHairpin(d.hairpin);
    else if (d.tuplet) editor.makeTuplet(Number(d.tuplet), 2);
    else if ('grace' in d) editor.toggleGrace();
  });

  $('#undo').addEventListener('click', () => { history.undo(); editor.render(); });
  $('#redo').addEventListener('click', () => { history.redo(); editor.render(); });

  $('#menu-toggle').addEventListener('click', (e) => {
    const panel = $('#panel');
    panel.hidden = !panel.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!panel.hidden));
    editor.scheduleRender();
  });

  $('#title').addEventListener('change', (e) => editor.setTitle(e.target.value || 'Untitled'));
  $('#composer').addEventListener('change', (e) => {
    history.do({ type: 'patchScore', patch: { composer: e.target.value } });
    editor.render();
  });
  $('#tempo').addEventListener('change', (e) => {
    const bpm = Math.min(240, Math.max(30, Number(e.target.value) || 96));
    e.target.value = bpm;
    editor.setTempo(bpm);
  });
  // Delegated from the document, not the settings panel: Open now also sits in
  // the top bar and in the empty-score hint, and both are outside the panel.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (btn) runAction(btn.dataset.action);
  });

  $('#file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) await importFile(file);
  });
}

// --- actions --------------------------------------------------------------

async function runAction(action) {
  const score = history.score;
  switch (action) {
    case 'add-bar': editor.addMeasure(); workspace.jump(score.parts[0].measures.length-1); toast('Bar added'); break;
    case 'remove-bar': editor.removeLastMeasure(); break;

    case 'bar-prev': workspace.jump(editor.focusBar - 1); break;
    case 'bar-next': workspace.jump(editor.focusBar + 1); break;

    case 'insert-bar-here': {
      const mi = editor.focusBar;
      history.do({ type: 'insertMeasure', index: mi });
      editor.selection = null;
      editor.setFocusBar(mi);
      editor.render();
      toast(`Bar inserted at ${mi + 1}`);
      break;
    }

    case 'remove-bar-here': {
      const mi = editor.focusBar;
      if (score.parts[0].measures.length <= 1) break;
      history.do({ type: 'removeMeasure', index: mi });
      editor.selection = null;
      editor.setFocusBar(Math.max(0, mi - 1));
      editor.render();
      toast(`Bar ${mi + 1} removed`);
      break;
    }
    case 'pdf': pdf?.open(); break;
    case 'import': $('#file').click(); break;

    case 'export-musicxml':
      download(`${safeName(score.title)}.musicxml`, scoreToMusicXML(score), 'application/vnd.recordare.musicxml+xml');
      toast('MusicXML exported');
      break;

    case 'export-mei':
      download(`${safeName(score.title)}.mei`, scoreToMei(score), 'application/xml');
      toast('MEI exported');
      break;

    case 'export-midi': {
      const b64 = editor.engraver.toolkit.renderToMIDI();
      download(`${safeName(score.title)}.mid`, base64ToBytes(b64), 'audio/midi');
      toast('MIDI exported');
      break;
    }

    case 'add-staff': {
      const preset = INSTRUMENT_PRESETS[Number($('#instrument').value) || 0];
      const part = editor.addPart({ ...preset });
      toast(`Added ${part.name || 'staff'}`);
      break;
    }

    case 'new': {
      $('#newdialog .problem').textContent = '';
      $('#newtitle').value = '';
      $('#newdialog').showModal();
      break;
    }

    case 'save-cloud': await saveCloud(); break;
    case 'open-cloud': await openCloud(); break;
    default: break;
  }
}

async function importFile(file) {
  if (/\.pdf$/i.test(file.name) || file.type==='application/pdf') return pdf?.open(file);
  if ($('dialog[open]')) return;
  try {
    // Read as bytes and decide from the content, not the extension: Audiveris
    // and MuseScore both hand you a compressed .mxl, and a compressed file
    // saved under a .xml name is still compressed.
    const buffer = await file.arrayBuffer();
    const text = looksCompressed(buffer)
      ? await readMxl(buffer)
      : new TextDecoder().decode(buffer);

    const imported = musicXmlToScore(text);
    if (!switchScore(imported)) return;

    const parts = imported.parts.length;
    const bars = imported.parts[0] ? imported.parts[0].measures.length : 0;
    toast(`${imported.title || file.name} — ${parts} part${parts === 1 ? '' : 's'}, ${bars} bars`, 3000);
  } catch (err) {
    toast(`Could not open that file: ${err.message}`, 5000);
  }
}

/// Dropping a file anywhere on the page opens it. On a tablet this is the
/// Files app; on a desktop it is the folder the converter wrote to.
function wireFileDrop() {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };

  window.addEventListener('dragover', (e) => {
    stop(e);
    e.dataTransfer.dropEffect = 'copy';
    document.body.classList.add('is-dropping');
  });
  window.addEventListener('dragleave', (e) => {
    stop(e);
    if (e.relatedTarget === null) document.body.classList.remove('is-dropping');
  });
  window.addEventListener('drop', (e) => {
    stop(e);
    document.body.classList.remove('is-dropping');
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) importFile(file);
  });
}

function replaceScore(score) {
  window.notaWrite?.ink?.discard();
  staveSignature = '';
  editor.replaceScore(score);
  syncChrome();
  saveLocalSoon();
}

// --- keyboard -------------------------------------------------------------

function wireKeyboard() {
  window.addEventListener('keydown', (e) => {
    if ($('dialog[open]')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || e.target.isContentEditable) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }

    const mod = e.metaKey || e.ctrlKey;

    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) history.redo(); else history.undo();
      editor.render();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveCloud(); return; }
    if (mod) return;

    if(!document.body.classList.contains('is-writing') && !e.shiftKey && /^[a-g]$/i.test(e.key)){
      e.preventDefault();if(!e.repeat)editor.typePitch(e.key.toLowerCase());return;
    }
    if(document.body.classList.contains('is-writing') && /^[1-7]$/.test(e.key)) {e.preventDefault();return;}
    switch (e.key) {
      case '1': case '2': case '3': case '4': case '5': case '6': case '7': {
        const dur = DURATIONS[Number(e.key) - 1];
        if (dur) { editor.setRestMode(false); editor.setDuration(dur); }
        e.preventDefault();
        break;
      }
      case '.': editor.toggleDot(); e.preventDefault(); break;
      case 't': case 'T': editor.toggleTie(); e.preventDefault(); break;
      case 'r': case 'R': editor.setRestMode(!editor.armed.rest); e.preventDefault(); break;
      case 'c': case 'C': editor.setChordMode(!editor.armed.chord); e.preventDefault(); break;
      case 's': case 'S': editor.setAccidental('s'); e.preventDefault(); break;
      case 'f': case 'F': editor.setAccidental('f'); e.preventDefault(); break;
      case 'n': case 'N': editor.setAccidental('n'); e.preventDefault(); break;
      case 'ArrowUp': editor.transposeSelection(e.shiftKey ? 7 : 1); e.preventDefault(); break;
      case 'ArrowDown': editor.transposeSelection(e.shiftKey ? -7 : -1); e.preventDefault(); break;
      case 'ArrowLeft': editor.moveSelection(-1); e.preventDefault(); break;
      case 'ArrowRight': editor.moveSelection(1); e.preventDefault(); break;
      case 'Backspace': case 'Delete': deleteSelected(); e.preventDefault(); break;
      case 'Escape': editor.select(null); break;
      case ' ': togglePlay(); e.preventDefault(); break;
      default: break;
    }
  });
}

// --- transport ------------------------------------------------------------

function wirePlayback() {
  $('#play').addEventListener('click', () => togglePlay());

  let previousFrame;
  playback.onTick = (ms) => {
    practice?.tick(ms);
    if (ms===null) previousFrame=null;
    if (ms === null) { editor.setPlayingIds([]); return; }
    const frame = frameAt(ms);
    if (frame===previousFrame) return;
    previousFrame=frame;
    const ids = frame?.ids || [];
    editor.setPlayingIds(playback.soundingIds ? ids.filter(id=>playback.soundingIds.has(id)) : ids);
  };

  playback.onEnd = () => setPlayButton(false);
}

// Precompute which ids are sounding at each point in the timemap, so the
// cursor is a lookup rather than a scan every frame.
function buildCursorFrames(timemap) {
  const active = new Set();
  const frames = [];
  for (const entry of timemap) {
    for (const id of entry.off || []) active.delete(id);
    for (const id of entry.on || []) active.add(id);
    frames.push({ t: entry.tstamp || 0, ids: [...active] });
  }
  return frames;
}

function frameAt(ms) {
  let lo = 0; let hi = cursorFrames.length - 1; let best = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cursorFrames[mid].t <= ms) { best = cursorFrames[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

async function togglePlay(fromMs = 0, options = {}) {
  if ($('#play').disabled) return false;
  if (playback.playing) { playback.stop(); setPlayButton(false); return; }
  const timemap = editor.engraver.timemap || [];
  cursorFrames = buildCursorFrames(timemap);
  if (!playback.volume) { toast('Raise the volume in Sound'); return; }
  let scheduled;
  $('#play').disabled = true;
  try { scheduled = await playback.play(history.score, timemap, {fromMs,...options}); }
  catch(err) {
    playback.stop(); setPlayButton(false);
    toast(err.name === 'AbortError' ? 'Stopped' : err.message+' Try Sound → Test sound.',4000);
    return;
  } finally { $('#play').disabled = false; }
  if (!scheduled) {
    // Two very different failures look the same from the outside: an empty
    // score, and an audio engine the system never let start.
    if (options.mix) { toast('No audible notes in those bars. Check the mixer and range.',3200); return false; }
    const state = playback.audioState;
    toast(playback.engine === 'media' || state.startsWith('running') ? 'Nothing to play yet' : `Audio did not start (${state})`);
    return;
  }
  setPlayButton(true);
  return true;
}

function setPlayButton(on) {
  const btn = $('#play');
  btn.classList.toggle('is-playing', on);
  btn.querySelector('.btn__label').textContent = on ? 'Stop' : 'Play';
  btn.setAttribute('aria-label', on ? 'Stop' : 'Play');
  btn.querySelector('.ico').innerHTML = on
    ? '<rect x="4" y="4" width="8" height="8" rx="1.2"/>'
    : '<path d="M4 2.5v11l9-5.5z"/>';
}

// --- storage --------------------------------------------------------------

let saveTimer = null;
function saveLocalSoon() {
  clearTimeout(saveTimer);
  $('#saved').textContent = 'Saving…';
  saveTimer = setTimeout(saveNow, 350);
}

const ARCHIVE = 'notawrite.draft.v1.';
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  try {
    localStorage.setItem(STORE_KEY,JSON.stringify(history.score));
    $('#saved').textContent = 'Saved locally';
    return true;
  } catch {
    $('#saved').textContent = 'Unsaved';
    toast('Storage unavailable. Export MusicXML to keep your work.');
    return false;
  }
}

function switchScore(next) {
  const ink = window.notaWrite?.ink;
  const error = message => {
    const output = $('dialog[open] .problem');
    if (output) output.textContent = message;
    else toast(message,4000);
    return false;
  };
  if (ink?.strokes.length || ink?.current) return error('Convert or clear the pending Pencil strokes first.');
  if (!next?.parts?.length || !next.parts[0].measures?.length) return error('Unable to read this score.');
  const old = history.score;
  if (!saveNow()) return error('Save failed. Check device storage before switching scores.');
  try {
    const key = ARCHIVE + old.id;
    localStorage.setItem(key,JSON.stringify({score:old,time:Date.now()}));
    localStorage.setItem(STORE_KEY,JSON.stringify(next));
  } catch {
    return error('Unable to save. Export the current score and check available storage.');
  }
  playback.stop(); setPlayButton(false);
  editor.cancelReplace?.();editor.fresh=null;
  editor.focusedBar = 0;
  editor.armed = {dur:4,dots:0,accid:null,rest:false,chord:false};
  $('#panel').hidden = true;
  $('#menu-toggle').setAttribute('aria-expanded','false');
  workspace?.closeKeys();
  replaceScore(next);
  sheet.scrollTo(0,0);
  window.showTab('notes');
  $('dialog[open]')?.close();
  $('#saved').textContent = 'Saved locally';
  return true;
}

function wireStudio() {
  for (const button of document.querySelectorAll('[data-close]')) {
    button.onclick = () => button.closest('dialog').close();
  }
  $('#tapmode').onclick = () => {
    if (window.notaWrite.ink.enabled) $('#pencil').click();
    else window.showTab('notes');
  };
  $('#createform').onsubmit = e => {
    e.preventDefault();
    const next = templateById($('#template').value).build(Number($('#bars').value));
    next.title = $('#newtitle').value.trim() || 'Untitled';
    [next.scoreDef.meterCount,next.scoreDef.meterUnit] = $('#newmeter').value.split('/').map(Number);
    if (switchScore(next)) toast('Created ' + next.title);
  };
  $('#example').onclick = () => {
    if(switchScore(practiceExample())) {
      editor.setActivePart(history.score.parts[2].id);
      $('#practice').click();
    }
  };
  $('#library').onclick = () => {
    const list = $('#scorelist'), problem = $('#drafts .problem');
    list.replaceChildren();
    problem.textContent = '';
    const entries = [];
    try {
      for (const key of Object.keys(localStorage).filter(k=>k.startsWith(ARCHIVE))) {
        const entry = JSON.parse(localStorage.getItem(key));
        if (entry.score.id !== history.score.id) entries.push(entry);
      }
    } catch { problem.textContent = 'Some saved scores could not be read.'; }
    entries.sort((a,b)=>b.time-a.time);
    entries.unshift({score:history.score});
    for (const {score,time} of entries) {
      const button = document.createElement('button'), detail = document.createElement('span');
      button.className = 'btn';
      button.disabled = !time;
      button.textContent = score.title || 'Untitled';
      detail.textContent = (time ? new Date(time).toLocaleString() : 'Open now') + ' · ' +
        score.parts.length+(score.parts.length===1?' staff':' staves')+' · '+score.parts[0].measures.length+' bars';
      button.append(detail);
      button.onclick = () => switchScore(score);
      list.append(button);
    }
    const search = $('#findscore');
    search.value = '';
    $('#nomatches').hidden = true;
    search.oninput = () => {
      const term = search.value.trim().toLowerCase();
      for(const item of list.children) item.hidden = !item.firstChild.textContent.toLowerCase().includes(term);
      $('#nomatches').hidden = !!list.querySelector('button:not([hidden])');
    };
    $('#drafts').showModal();
  };
  window.addEventListener('pagehide',()=>{if(saveTimer) saveNow();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && saveTimer) saveNow();});

  const engine = $('#engine'), volume = $('#volume'), hear = $('#hear'), diag = $('#diagnostic');
  try {
    const prefs = JSON.parse(localStorage.getItem('notawrite.sound') || '{}');
    engine.value = prefs.engine === 'media' ? 'media' : 'live';
    volume.value = prefs.volume ?? 80;
    hear.checked = prefs.hear !== false;
  } catch {}
  function configure() {
    playback.engine = engine.value;
    playback.volume = Number(volume.value)/100;
    $('#voltext').textContent = volume.value+'%';
    if (playback.master) playback.master.gain.value = playback.volume;
    try {
      localStorage.setItem('notawrite.sound',JSON.stringify({engine:engine.value,volume:volume.value,hear:hear.checked}));
    } catch {}
  }
  configure();
  volume.oninput = hear.onchange = configure;
  engine.onchange = () => { playback.stop(); setPlayButton(false); configure(); diag.textContent=''; };
  $('#audio').onclick = () => {
    playback.stop(); setPlayButton(false);
    diag.textContent = 'Test plays three rising notes.';
    $('#sounddialog').showModal();
  };
  $('#testaudio').onclick = async () => {
    if (!playback.volume) {diag.textContent='Volume is zero. Raise the slider.';return;}
    try {
      await playback.preview([60,64,67].map((midi,i)=>({midi,at:i*.32,length:.31})));
      diag.textContent = engine.value==='live' ? 'Live audio · '+playback.audioState : 'Compatibility audio · piano';
    } catch (err) { diag.textContent='Sound could not start. '+err.message; }
  };
  const prime = () => {
    if (hear.checked && playback.engine==='live' && playback.ctx?.state!=='running')
      playback.unlock().catch(()=>{});
  };
  for (const event of ['pointerdown','pointerup','touchend']) {
    document.addEventListener(event,e=>{
      if (e.target.closest('#sheet,.ink,#convert,#ivories')) prime();
    },{capture:true,passive:true});
  }
  history.onChange((score,reason)=>{
    if (!hear.checked || playback.playing || reason!=='do') return;
    const op = history.past.at(-1)?.op;
    const insert = [...(op?.ops || [op])].reverse().find(o=>o?.type==='insertElement');
    if (!insert || insert.element.kind==='rest') return;
    const part = score.parts.find(p=>p.id===insert.partId);
    if (!part) return;
    const notes = insert.element.notes || [insert.element];
    playback.preview(notes.map(n=>({midi:midiOf(n,keySigAt(score,part,insert.mi))+soundingShift(part,insert.mi),
      sound:part.sound,at:0,length:.34}))).catch(err=>{
        if(err.name!=='AbortError') toast('Try Sound → Test sound');
      });
  });
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const score = JSON.parse(raw);
    return score && score.parts && score.parts.length ? score : null;
  } catch (_) { return null; }
}

function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) || `d${Date.now()}${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

async function saveCloud() {
  const score = history.score;
  try {
    const res = await fetch(api('/api/scores'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': deviceId() },
      body: JSON.stringify({ id: score.id, title: score.title, score }),
    });
    if (!res.ok) throw new Error(await res.text());
    toast('Saved to cloud');
  } catch (err) {
    toast('Cloud save unavailable - kept in this browser', 3200);
  }
}

function choose(title, choices) {
  const dialog = document.createElement('dialog');
  dialog.className='studio';
  const h = document.createElement('h2');
  h.textContent = title;
  dialog.append(h);
  let pick = -1;
  const cancel = document.createElement('button');
  cancel.className='btn';
  cancel.textContent='Cancel';
  cancel.autofocus = true;
  cancel.onclick = () => dialog.close();
  for (const [index,label] of choices.entries()) {
    const button = document.createElement('button');
    button.className='btn choice';
    button.textContent=label;
    button.onclick=()=>{pick=index; dialog.close();};
    dialog.append(button);
  }
  dialog.append(cancel);
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove(); resolve(pick);};
    dialog.showModal();
  });
}

async function openCloud() {
  try {
    const res = await fetch(api('/api/scores'), { headers: { 'x-device-id': deviceId() } });
    if (!res.ok) throw new Error('list failed');
    const { scores } = await res.json();
    if (!scores || !scores.length) { toast('No saved scores yet'); return; }

    const index = await choose('Open cloud score',scores.map(s=>s.title+' · '+new Date(s.updated).toLocaleString()));
    if (index < 0) return;

    const one = await fetch(api(`/api/scores/${encodeURIComponent(scores[index].id)}`), {
      headers: { 'x-device-id': deviceId() },
    });
    if (!one.ok) throw new Error('fetch failed');
    if (!switchScore(await one.json())) return;
    toast(`Opened ${scores[index].title}`);
  } catch (err) {
    toast('Cloud is not reachable', 3000);
  }
}

// --- helpers --------------------------------------------------------------

function safeName(title) {
  return (title || 'score').replace(/[^\w \-.]+/g, '').trim().replace(/\s+/g, '-') || 'score';
}

function download(filename, data, type) {
  const blob = data instanceof Uint8Array ? new Blob([data], { type }) : new Blob([data], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function base64ToBytes(b64) {
  const clean = b64.replace(/^data:[^,]+,/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let toastTimer = null;
function toast(message, ms = 2000) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-up'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-up');
    setTimeout(() => { el.hidden = true; }, 220);
  }, ms);
}

/// Which build this is. The web build comes from Cloudflare's own version
/// metadata, so it changes on every deploy with nothing to remember; the app
/// build is injected by the native shell when there is one. Between them you
/// can always tell what the iPad is actually running.
async function showBuild() {
  const el = $('#build-info');
  if (!el) return;

  const native = typeof window !== 'undefined' ? window.NOTAWRITE_NATIVE : null;
  const parts = [];

  // The source build, shipped as a file, so the zip you unpacked and the thing
  // running on the iPad carry the same number.
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (res.ok) {
      const meta = await res.json();
      parts.push(`notaWrite ${meta.version} build ${meta.build}`);
    }
  } catch (_) { /* a missing version.json is not worth a visible error */ }

  if (native) parts.push(`app ${native.version} (${native.build})`);
  parts.push(`audio ${playback.audioState}`);

  try {
    const res = await fetch(api('/api/version'), { cache: 'no-store' });
    if (res.ok) {
      const v = await res.json();
      parts.push(`web ${v.build}`);
      if (v.deployed) {
        parts.push(new Date(v.deployed).toLocaleString(undefined, {
          month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        }));
      }
    } else {
      parts.push('web dev');
    }
  } catch (_) {
    parts.push('web offline');
  }

  el.textContent = parts.join(' · ');
}

/// Typing words under notes. The field stays focused so the iPad keyboard does
/// not drop between syllables; the key that ends a syllable also says how it
/// joins the next one, which is how every notation app does this.
function wireLyrics() {
  const field = $('#lyric-input');
  const verse = $('#lyric-verse');
  if (!field || !verse) return;

  const commit = (con) => {
    editor.setSyllable(field.value, con);
    field.value = editor.currentSyl ? editor.currentSyl.text : '';
    field.focus();
  };

  field.addEventListener('keydown', (event) => {
    if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); commit(''); }
    else if (event.key === '-') { event.preventDefault(); commit('d'); }
    else if (event.key === '_') { event.preventDefault(); commit('u'); }
    else if (event.key === 'ArrowRight' && !field.value) { event.preventDefault(); editor.stepLyric(1); }
    else if (event.key === 'ArrowLeft' && !field.value) { event.preventDefault(); editor.stepLyric(-1); }
    else if (event.key === 'Backspace' && !field.value) { event.preventDefault(); editor.stepLyric(-1); }
    // Every other key types normally; the arrows above only move on an empty
    // field so they still edit the text the user is partway through.
    event.stopPropagation();
  });

  // Leaving the field should not lose what was typed into it. The note and
  // verse are captured now and written after the tap that caused the blur has
  // finished, so a re-render cannot land in the middle of it and the syllable
  // cannot end up on whichever note was tapped next.
  field.addEventListener('blur', () => {
    const typed = field.value.trim();
    const existing = editor.currentSyl;
    if (!typed || (existing && existing.text === typed)) return;
    const elementId = editor.selection;
    const n = editor.lyricVerse;
    const con = existing ? existing.con : '';
    setTimeout(() => {
      editor.setSyllable(typed, con, { advance: false, elementId, verse: n });
    }, 0);
  });

  // With the Lyrics tab open, tapping a note should put the keyboard where the
  // next syllable goes rather than making the user reach for the field.
  $('#sheet').addEventListener('pointerup', () => {
    const panel = document.querySelector('[data-panel="lyrics"]');
    if (panel && !panel.hidden) setTimeout(() => field.focus(), 0);
  });

  verse.addEventListener('change', () => {
    editor.setLyricVerse(Number(verse.value));
    field.value = editor.currentSyl ? editor.currentSyl.text : '';
    field.focus();
  });

  $('#lyric-prev').addEventListener('click', () => { editor.stepLyric(-1); field.focus(); });
  $('#lyric-next').addEventListener('click', () => { editor.stepLyric(1); field.focus(); });
  $('#lyric-clear').addEventListener('click', () => {
    editor.clearSyllable();
    field.value = '';
    field.focus();
  });
}

/// Moving a selected note without a keyboard: buttons for precision, dragging
/// for speed. Both end up in the same place, so either works in any bar.
function wireNoteMoves() {
  document.querySelectorAll('[data-step]').forEach((pad) => {
    pad.addEventListener('click', () => {
      if (!editor.selection) { toast('Tap a note first'); return; }
      editor.transposeSelection(Number(pad.dataset.step));
    });
  });

  // While a note is being dragged, say what pitch it has reached - on a small
  // staff the noteheads are too close together to judge by eye.
  const chip = $('#pitch-chip');
  editor.onPitchDrag = (steps) => {
    if (steps === null || !editor.selection) { chip.hidden = true; return; }
    const name = editor.pitchAfter(steps);
    if (!name) { chip.hidden = true; return; }
    chip.textContent = name;
    chip.hidden = false;
  };
}

/// A second voice is what puts two parts on one staff, each with its own stems.
function wireVoices() {
  const pad = $('[data-voice-cycle]');
  if (!pad) return;
  pad.addEventListener('click', () => {
    // Four voices is the most a staff takes, and one button keeps the toolbar
    // short enough that the pads past it stay reachable on an iPad.
    const next = (editor.activeVoice + 1) % 4;
    editor.setActiveVoice(next);
    toast(`Voice ${next + 1}`);
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  navigator.serviceWorker.register('./sw.js').catch(() => { /* fine without it */ });
}

void cloneScore;
boot();
