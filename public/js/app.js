// Wiring. Everything that touches the score goes through the editor, which
// goes through the history, which goes through the operation log.

import {
  makeScore, cloneScore, CLEFS, staffRuns, meterAt, keySigAt, clefAt,
  ARTICULATIONS, ORNAMENTS, DYNAMICS, BARLINES,
} from './model/score.js';
import { TEMPLATES, INSTRUMENT_PRESETS, SOUNDS, templateById } from './model/templates.js';
import { History } from './model/history.js';
import { Editor } from './ui/editor.js';
import { Playback } from './audio/playback.js';
import { scoreToMusicXML, musicXmlToScore } from './render/musicxml.js';
import { scoreToMei } from './render/mei.js';
import { InkCanvas } from './ink/inkcanvas.js';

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
let ink;
let cursorFrames = [];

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
    if (info.blocked === 'tuplet') toast(`A triplet needs ${info.need} notes in a row`, 2400);
    else if (info.blocked === 'dot') toast('A dot would overflow the bar', 2200);
    else if (info.clamped) toast(`Bar was full — shortened to fit`, 2200);
    else if (info.added) toast('Bar was full — added a bar', 2000);
    else if (info.spilled) toast(`Bar was full — moved to bar ${info.bar}`, 2000);
  };

  buildDurationPads();
  buildStavePickers();
  buildBarPickers();
  buildDynamicPads();
  wireTabs();
  wireLyrics();
  wireVoices();
  wireNoteMoves();
  wireChrome();
  wireStaves();
  wireBarInspector();
  wireKeyboard();
  wirePlayback();

  try {
    await editor.init();
  } catch (err) {
    sheet.innerHTML = `<p class="render-error">Could not start the engraver.<br>${err.message}</p>`;
    return;
  }

  syncChrome();
  registerServiceWorker();
  setupInk();
  showBuild();
}

// --- pencil ---------------------------------------------------------------

async function setupInk() {
  ink = new InkCanvas({
    container: sheet,
    editor,
    onResult: (result) => {
      if (result.ok) {
        const sure = result.confidence !== undefined && result.confidence < 0.72;
        toast(sure ? `${result.message} — unsure, ⌘Z to undo` : result.message,
          sure ? 2600 : 1500);
      } else {
        toast(result.message, 2200);
      }
    },
  });

  // Re-measure the overlay whenever the score is laid out again.
  const originalRender = editor.render.bind(editor);
  editor.render = (...args) => {
    const out = originalRender(...args);
    if (ink) requestAnimationFrame(() => ink.resize());
    return out;
  };

  $('#pencil').addEventListener('click', () => togglePencil());
  $('#finger-draws').addEventListener('change', (e) => ink.setFingerDraws(e.target.checked));

  try {
    await ink.load();
  } catch (err) {
    $('#pencil').disabled = true;
    $('#pencil').title = 'Handwriting model could not load';
  }
  editor.setInk(ink);
  ink.resize();

  // A handle for poking at the app from a console. There is no desktop Xcode
  // or devtools on an iPad, so this is often the only way to see inside.
  window.notaWrite = { editor, history, ink, playback, toast };
}

function togglePencil(force) {
  if (!ink) return;
  const on = force === undefined ? !ink.enabled : force;
  ink.setEnabled(on);
  $('#pencil').classList.toggle('is-on', on);
  $('#pencil').setAttribute('aria-pressed', String(on));
  sheet.classList.toggle('is-inking', on);
  $('#hint').textContent = on
    ? 'Draw a note with the pencil — pause and it becomes notation'
    : 'Tap a staff line to place a note';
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
       aria-label="${DURATION_NAMES[dur]} note">${noteIcon(dur)}</button>`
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

  list.addEventListener('click', (e) => {
    const row = e.target.closest('.stave');
    if (!row) return;
    const partId = row.dataset.part;

    const move = e.target.closest('[data-move]');
    if (move) { editor.movePart(partId, Number(move.dataset.move)); return; }

    if (e.target.closest('[data-remove]')) {
      const part = history.score.parts.find((p) => p.id === partId);
      const label = part && part.name ? `"${part.name}"` : 'this staff';
      if (confirm(`Remove ${label} and everything written on it?`)) editor.removePart(partId);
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

function syncChrome() {
  if (!editor) return;
  const { armed } = editor;

  document.querySelectorAll('[data-dur]').forEach((pad) => {
    pad.classList.toggle('is-on', Number(pad.dataset.dur) === armed.dur && !armed.rest);
  });
  $('[data-dot]').classList.toggle('is-on', armed.dots > 0);
  $('[data-rest]').classList.toggle('is-on', armed.rest);
  const chordPad = $('[data-chord]');
  chordPad.classList.toggle('is-on', armed.chord);
  chordPad.setAttribute('aria-pressed', String(armed.chord));
  document.querySelectorAll('[data-accid]').forEach((pad) => {
    pad.classList.toggle('is-on', pad.dataset.accid === armed.accid);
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

    if (d.action) { runAction(d.action); return; }

    // Marks need something selected; say so rather than failing silently.
    const needsNote = d.artic || d.orn || d.dynam || d.hairpin
      || 'fermata' in d || 'slur' in d || d.tuplet || 'grace' in d;
    if (needsNote && !editor.selection) {
      toast('Select a note first', 1800);
      return;
    }

    if (d.dur) { editor.setRestMode(false); editor.setDuration(Number(d.dur)); }
    else if ('dot' in d) editor.toggleDot();
    else if ('tie' in d) editor.toggleTie();
    else if ('slur' in d) editor.toggleSlur();
    else if (d.accid) editor.setAccidental(d.accid);
    else if ('rest' in d) editor.setRestMode(!editor.armed.rest);
    else if ('chord' in d) {
      const on = !editor.armed.chord;
      editor.setChordMode(on);
      if (on && !editor.selection) toast('Chord: tap a note first, then tap the pitches to stack');
    }
    else if ('delete' in d) editor.deleteSelection();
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
  $('#panel').addEventListener('click', (e) => {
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
    case 'add-bar': editor.addMeasure(); toast('Bar added'); break;
    case 'remove-bar': editor.removeLastMeasure(); break;

    case 'bar-prev': editor.setFocusBar(editor.focusBar - 1); syncBarInspector(); break;
    case 'bar-next': editor.setFocusBar(editor.focusBar + 1); syncBarInspector(); break;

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
      const template = templateById($('#template').value);
      if (!confirm(`Start a new ${template.name} score? The current one is saved in this browser until you replace it.`)) return;
      replaceScore(template.build(4));
      toast(`New score: ${template.name}`);
      break;
    }

    case 'export-ink': {
      const log = InkCanvas.corrections();
      if (!log.length) {
        toast('No corrections logged yet — they build up as you fix misreadings', 3000);
        break;
      }
      download(`${safeName(score.title)}-handwriting.json`, JSON.stringify(log, null, 1), 'application/json');
      toast(`Exported ${log.length} correction${log.length === 1 ? '' : 's'}`);
      break;
    }

    case 'save-cloud': await saveCloud(); break;
    case 'open-cloud': await openCloud(); break;
    default: break;
  }
}

async function importFile(file) {
  try {
    const text = await file.text();
    const imported = musicXmlToScore(text);
    replaceScore(imported);
    toast(`Imported ${imported.parts.length} part${imported.parts.length === 1 ? '' : 's'}`);
  } catch (err) {
    toast(`Import failed: ${err.message}`, 4000);
  }
}

function replaceScore(score) {
  staveSignature = '';
  editor.replaceScore(score);
  syncChrome();
  saveLocalSoon();
}

// --- keyboard -------------------------------------------------------------

function wireKeyboard() {
  window.addEventListener('keydown', (e) => {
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

    const index = DURATIONS.indexOf(0);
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
      case 'p': case 'P': togglePencil(); e.preventDefault(); break;
      case 's': case 'S': editor.setAccidental('s'); e.preventDefault(); break;
      case 'f': case 'F': editor.setAccidental('f'); e.preventDefault(); break;
      case 'n': case 'N': editor.setAccidental('n'); e.preventDefault(); break;
      case 'ArrowUp': editor.transposeSelection(e.shiftKey ? 7 : 1); e.preventDefault(); break;
      case 'ArrowDown': editor.transposeSelection(e.shiftKey ? -7 : -1); e.preventDefault(); break;
      case 'ArrowLeft': editor.moveSelection(-1); e.preventDefault(); break;
      case 'ArrowRight': editor.moveSelection(1); e.preventDefault(); break;
      case 'Backspace': case 'Delete': editor.deleteSelection(); e.preventDefault(); break;
      case 'Escape': editor.select(null); break;
      case ' ': togglePlay(); e.preventDefault(); break;
      default: break;
    }
    void index;
  });
}

// --- transport ------------------------------------------------------------

function wirePlayback() {
  $('#play').addEventListener('click', togglePlay);

  playback.onTick = (ms) => {
    if (ms === null) { editor.setPlayingIds([]); return; }
    const frame = frameAt(ms);
    editor.setPlayingIds(frame ? frame.ids : []);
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

async function togglePlay() {
  if (playback.playing) { playback.stop(); setPlayButton(false); return; }
  const timemap = editor.engraver.timemap || [];
  cursorFrames = buildCursorFrames(timemap);
  const scheduled = await playback.play(history.score, timemap);
  if (!scheduled) {
    // Two very different failures look the same from the outside: an empty
    // score, and an audio engine the system never let start.
    const state = playback.audioState;
    toast(state.startsWith('running') ? 'Nothing to play yet' : `Audio did not start (${state})`);
    return;
  }
  setPlayButton(true);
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
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(history.score)); } catch (_) { /* full or private */ }
  }, 400);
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

async function openCloud() {
  try {
    const res = await fetch(api('/api/scores'), { headers: { 'x-device-id': deviceId() } });
    if (!res.ok) throw new Error('list failed');
    const { scores } = await res.json();
    if (!scores || !scores.length) { toast('No saved scores yet'); return; }

    const lines = scores.map((s, i) => `${i + 1}. ${s.title}  (${new Date(s.updated).toLocaleString()})`);
    const pick = prompt(`Open which score?\n\n${lines.join('\n')}`, '1');
    const index = Number(pick) - 1;
    if (Number.isNaN(index) || !scores[index]) return;

    const one = await fetch(api(`/api/scores/${encodeURIComponent(scores[index].id)}`), {
      headers: { 'x-device-id': deviceId() },
    });
    if (!one.ok) throw new Error('fetch failed');
    replaceScore(await one.json());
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
