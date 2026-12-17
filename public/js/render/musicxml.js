import {beamEdges} from '../model/beams.js';
// MusicXML in and out. This is the format the OMR server speaks and the one
// every other notation program reads, so it is the app's door to the world.
// It is produced on export and parsed on import - never held as the live score.

import {
  newId, makeScore, makePart, makeMeasure, makeVoice, makeNote, makeRest, makeChord, wordPositions,
} from '../model/score.js';

const TYPE_BY_DUR = {
  1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth',
  16: '16th', 32: '32nd', 64: '64th',
};
const DUR_BY_TYPE = Object.fromEntries(
  Object.entries(TYPE_BY_DUR).map(([dur, type]) => [type, Number(dur)]),
);
const ACCID_TO_ALTER = { s: 1, f: -1, n: 0, ss: 2, ff: -2 };
const ALTER_TO_ACCID = { 1: 'sharp', '-1': 'flat', 0: 'natural', 2: 'double-sharp', '-2': 'flat-flat' };
const ACCID_FROM_NAME = {
  sharp: 's', flat: 'f', natural: 'n', 'double-sharp': 'ss', 'flat-flat': 'ff', 'sharp-sharp': 'ss',
};

const DIVISIONS = 768; // divisible by 3 and by 2 many times over, so tuplets stay exact

function esc(s) {
  return String(s ?? '').replace(/[<>&"']/g, (c) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]
  ));
}

function divisionsFor(dur, dots) {
  let base = (DIVISIONS * 4) / dur;
  let total = base;
  for (let i = 0; i < dots; i++) { base /= 2; total += base; }
  return Math.round(total);
}

const CLEF_XML = {
  treble: { sign: 'G', line: 2 },
  bass: { sign: 'F', line: 4 },
  alto: { sign: 'C', line: 3 },
};

// --- export ---------------------------------------------------------------

function noteXml(note, { isChordMember = false, dur, dots, voice }) {
  const bits = ['<note>'];
  if (isChordMember) bits.push('<chord/>');
  bits.push('<pitch>');
  bits.push(`<step>${note.pname.toUpperCase()}</step>`);
  if (note.accid && ACCID_TO_ALTER[note.accid] !== 0) {
    bits.push(`<alter>${ACCID_TO_ALTER[note.accid]}</alter>`);
  }
  bits.push(`<octave>${note.oct}</octave>`);
  bits.push('</pitch>');
  bits.push(`<duration>${divisionsFor(dur, dots)}</duration>`);
  bits.push(`<voice>${voice}</voice>`);
  bits.push(`<type>${TYPE_BY_DUR[dur] || 'quarter'}</type>`);
  for (let i = 0; i < dots; i++) bits.push('<dot/>');
  if (note.accid) bits.push(`<accidental>${ALTER_TO_ACCID[ACCID_TO_ALTER[note.accid]] || 'natural'}</accidental>`);
  bits.push('</note>');
  return bits.join('');
}

const SYLLABIC = { i: 'begin', m: 'middle', t: 'end' };

/// Read a note's <lyric> elements back into the model's sparse verse array.
/// The hyphen is implied by <syllabic>: begin and middle continue the word, so
/// they carry the dash the model stores explicitly.
function lyricsFromXml(noteEl) {
  const rows = [];
  noteEl.querySelectorAll(':scope > lyric').forEach((lyricEl) => {
    const body = text(lyricEl, 'text');
    if (!body) return;
    const verse = Number(lyricEl.getAttribute('number') || rows.length + 1);
    const syllabic = text(lyricEl, 'syllabic');
    const con = lyricEl.querySelector(':scope > extend') ? 'u'
      : (syllabic === 'begin' || syllabic === 'middle') ? 'd' : '';
    while (rows.length < verse) rows.push(null);
    rows[verse - 1] = { text: body, con };
  });
  return rows;
}

function lyricsXml(el, wordpos) {
  if (el.kind === 'rest' || !el.lyrics || !el.lyrics.length) return '';
  return el.lyrics.map((syl, i) => {
    if (!syl || !syl.text) return '';
    const verse = i + 1;
    const pos = wordpos && wordpos[verse];
    return `<lyric number="${verse}">`
      + `<syllabic>${pos ? SYLLABIC[pos] : 'single'}</syllabic>`
      + `<text>${esc(syl.text)}</text>`
      + (syl.con === 'u' ? '<extend/>' : '')
      + '</lyric>';
  }).join('');
}

function elementXml(el, voiceNumber, wordpos) {
  if (el.kind === 'rest') {
    return `<note><rest/><duration>${divisionsFor(el.dur, el.dots)}</duration>`
      + `<voice>${voiceNumber}</voice><type>${TYPE_BY_DUR[el.dur] || 'quarter'}</type>`
      + '<dot/>'.repeat(el.dots) + '</note>';
  }
  if (el.kind === 'chord') {
    // Words belong to the chord, so MusicXML hangs them on its first note.
    const verses = lyricsXml(el, wordpos);
    return el.notes.map((n, i) => {
      const one = noteXml(n, {
        isChordMember: i > 0, dur: el.dur, dots: el.dots, voice: voiceNumber,
      });
      return i === 0 && verses ? one.replace('</note>', `${verses}</note>`) : one;
    }).join('');
  }
  const tie = el.tie === 'i' ? '<tie type="start"/>' : el.tie === 't' ? '<tie type="stop"/>' : '';
  let body = noteXml(el, { dur: el.dur, dots: el.dots, voice: voiceNumber });
  const verses = lyricsXml(el, wordpos);
  if (verses) body = body.replace('</note>', `${verses}</note>`);
  return tie ? body.replace('<note>', `<note>${tie}`) : body;
}

export function scoreToMusicXML(score) {
  const { meterCount, meterUnit, keySig } = score.scoreDef;

  const partList = score.parts.map((p, i) => (
    `<score-part id="P${i + 1}"><part-name>${esc(p.name)}</part-name>`
    + `<part-abbreviation>${esc(p.abbr || '')}</part-abbreviation></score-part>`
  )).join('');

  const parts = score.parts.map((part, pi) => {
    const clef = CLEF_XML[part.clef] || CLEF_XML.treble;
    // Once per part: a hyphenated word can cross a barline.
    const wordpos = wordPositions(part);
    const measures = part.measures.map((measure, mi) => {
      const attrs = [];
      if (mi === 0) {
        attrs.push(`<divisions>${DIVISIONS}</divisions>`);
        attrs.push(`<key><fifths>${keySig}</fifths></key>`);
        attrs.push(`<time><beats>${meterCount}</beats><beat-type>${meterUnit}</beat-type></time>`);
        attrs.push(`<clef><sign>${clef.sign}</sign><line>${clef.line}</line></clef>`);
      } else if (measure.meter) {
        attrs.push(`<time><beats>${measure.meter.count}</beats><beat-type>${measure.meter.unit}</beat-type></time>`);
      }

      const voices = measure.voices.map((voice, vi) => {
        const notes = voice.elements
          .map((el,i)=>{
            const xml=elementXml(el,vi+1,wordpos.get(el.id));
            const edge=beamEdges(voice.elements,i);
            if(!edge)return xml;
            const beam=[1,2].slice(0,el.dur===16?2:1).map(n=>`<beam number="${n}">${edge}</beam>`).join('');
            return xml.replace(/<lyric |<\/note>/,match=>beam+match);
          }).join('');
        // A second or later voice has to be rewound to the start of the bar.
        const backup = vi > 0 ? `<backup><duration>${measureDivisions(measure.voices[vi - 1])}</duration></backup>` : '';
        return backup + notes;
      }).join('');

      const attrXml = attrs.length ? `<attributes>${attrs.join('')}</attributes>` : '';
      return `<measure number="${mi + 1}">${attrXml}${voices}</measure>`;
    }).join('');

    return `<part id="P${pi + 1}">${measures}</part>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>${esc(score.title)}</work-title></work>
  <identification>
    ${score.composer ? `<creator type="composer">${esc(score.composer)}</creator>` : ''}
    <encoding><software>notaWrite</software><encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date></encoding>
  </identification>
  <part-list>${partList}</part-list>
  ${parts}
</score-partwise>`;
}

function measureDivisions(voice) {
  return voice.elements.reduce((sum, el) => sum + divisionsFor(el.dur, el.dots), 0);
}

// --- import ---------------------------------------------------------------

function text(node, tag) {
  const el = node.querySelector(`:scope > ${tag}`);
  return el ? el.textContent.trim() : null;
}

function clefFromXml(sign, line) {
  if (sign === 'F') return 'bass';
  if (sign === 'C') return 'alto';
  return 'treble';
}

export function musicXmlToScore(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('That file is not valid XML.');

  const root = doc.querySelector('score-partwise');
  if (!root) throw new Error('Only score-partwise MusicXML is supported.');

  const title = doc.querySelector('work-title')?.textContent?.trim()
    || doc.querySelector('movement-title')?.textContent?.trim() || 'Imported score';
  const composer = doc.querySelector('creator[type="composer"]')?.textContent?.trim() || '';

  const names = new Map();
  doc.querySelectorAll('part-list > score-part').forEach((sp) => {
    names.set(sp.getAttribute('id'), {
      name: sp.querySelector('part-name')?.textContent?.trim() || 'Part',
      abbr: sp.querySelector('part-abbreviation')?.textContent?.trim() || '',
    });
  });

  const score = makeScore({ title, composer, parts: [] });
  let gotScoreDef = false;

  doc.querySelectorAll('score-partwise > part').forEach((partEl) => {
    const id = partEl.getAttribute('id');
    const meta = names.get(id) || { name: 'Part', abbr: '' };
    const part = makePart({ name: meta.name, abbr: meta.abbr, measures: 0 });
    part.measures = [];

    partEl.querySelectorAll(':scope > measure').forEach((measureEl) => {
      const measure = makeMeasure({ voices: [] });
      const byVoice = new Map();

      const attributes = measureEl.querySelector(':scope > attributes');
      if (attributes) {
        const sign = text(attributes.querySelector(':scope > clef') || attributes, 'sign');
        const line = text(attributes.querySelector(':scope > clef') || attributes, 'line');
        if (sign) part.clef = clefFromXml(sign, line);

        const fifths = text(attributes.querySelector(':scope > key') || attributes, 'fifths');
        const beats = text(attributes.querySelector(':scope > time') || attributes, 'beats');
        const beatType = text(attributes.querySelector(':scope > time') || attributes, 'beat-type');

        if (!gotScoreDef) {
          if (fifths !== null) score.scoreDef.keySig = Number(fifths);
          if (beats && beatType) {
            score.scoreDef.meterCount = Number(beats);
            score.scoreDef.meterUnit = Number(beatType);
          }
          gotScoreDef = true;
        } else if (beats && beatType) {
          measure.meter = { count: Number(beats), unit: Number(beatType) };
        }
      }

      const openBeams=new Map();
      measureEl.querySelectorAll(':scope > note').forEach((noteEl) => {
        const voiceNumber = Number(text(noteEl, 'voice') || 1);
        if (!byVoice.has(voiceNumber)) byVoice.set(voiceNumber, []);
        const list = byVoice.get(voiceNumber);

        const type = text(noteEl, 'type');
        const dur = DUR_BY_TYPE[type] || 4;
        const dots = noteEl.querySelectorAll(':scope > dot').length;

        if (noteEl.querySelector(':scope > rest')) {
          list.push(makeRest({ dur, dots }));
          return;
        }

        const pitch = noteEl.querySelector(':scope > pitch');
        if (!pitch) return;

        const step = (text(pitch, 'step') || 'C').toLowerCase();
        const oct = Number(text(pitch, 'octave') ?? 4);
        const alter = Number(text(pitch, 'alter') ?? 0);
        const written = text(noteEl, 'accidental');
        const accid = written ? (ACCID_FROM_NAME[written] || null)
          : (alter ? (alter > 0 ? (alter > 1 ? 'ss' : 's') : (alter < -1 ? 'ff' : 'f')) : null);

        const isChord = !!noteEl.querySelector(':scope > chord');
        const previous = list[list.length - 1];

        if (isChord && previous) {
          const chordVerses = lyricsFromXml(noteEl);
          if (chordVerses.length && !(previous.lyrics || []).length) previous.lyrics = chordVerses;
          if (previous.kind === 'chord') {
            previous.notes.push({ pname: step, oct, accid });
          } else if (previous.kind === 'note') {
            const promoted = makeChord({
              dur: previous.dur, dots: previous.dots,
              notes: [
                { pname: previous.pname, oct: previous.oct, accid: previous.accid },
                { pname: step, oct, accid },
              ],
            });
            if(previous.beam) promoted.beam=previous.beam;
            // The note's words belong to the chord it just became.
            if ((previous.lyrics || []).length) promoted.lyrics = previous.lyrics;
            list[list.length - 1] = promoted;
          }
          return;
        }

        const note = makeNote({ pname: step, oct, accid, dur, dots });
        const edge = noteEl.querySelector(':scope > beam[number="1"], :scope > beam:not([number])')?.textContent.trim();
        if(edge==='begin')openBeams.set(voiceNumber,newId('bm'));
        if(edge && openBeams.has(voiceNumber))note.beam=openBeams.get(voiceNumber);
        if(edge!=='begin' && edge!=='continue')openBeams.delete(voiceNumber);
        const tie = noteEl.querySelector(':scope > tie');
        if (tie) note.tie = tie.getAttribute('type') === 'start' ? 'i' : 't';
        const verses = lyricsFromXml(noteEl);
        if (verses.length) note.lyrics = verses;
        list.push(note);
      });

      const numbers = [...byVoice.keys()].sort((a, b) => a - b);
      measure.voices = numbers.length
        ? numbers.map((n, i) => makeVoice(i + 1, byVoice.get(n)))
        : [makeVoice(1, [])];
      part.measures.push(measure);
    });

    if (!part.measures.length) part.measures.push(makeMeasure());
    score.parts.push(part);
  });

  if (!score.parts.length) throw new Error('No parts found in that file.');
  return score;
}
