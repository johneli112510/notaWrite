import {beamEdges} from '../model/beams.js';
// Model to MEI. Verovio is MEI-native, so this is the rendering path.
// Every note carries its model id as xml:id, which is how a click on the
// rendered SVG finds its way back to the object that drew it.

import { meterAt, CLEFS, GROUP_SYMBOLS, staffRuns, wordPositions } from '../model/score.js';

function esc(s) {
  return String(s ?? '').replace(/[<>&"']/g, (c) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]
  ));
}

function keySigAttr(fifths) {
  if (!fifths) return '0';
  return fifths > 0 ? `${fifths}s` : `${-fifths}f`;
}

function noteXml(note) {
  const attrs = [
    `xml:id="${esc(note.id)}"`,
    `pname="${esc(note.pname)}"`,
    `oct="${note.oct}"`,
  ];
  if (note.accid) attrs.push(`accid="${esc(note.accid)}"`);
  return attrs;
}

function lyricsXml(el, wordpos) {
  if (el.kind === 'rest' || !el.lyrics || !el.lyrics.length) return '';
  return el.lyrics.map((syl, i) => {
    if (!syl || !syl.text) return '';
    const verse = i + 1;
    const pos = wordpos && wordpos[verse] ? ` wordpos="${wordpos[verse]}"` : '';
    const con = syl.con ? ` con="${esc(syl.con)}"` : '';
    return `<verse n="${verse}"><syl${pos}${con}>${esc(syl.text)}</syl></verse>`;
  }).join('');
}

function elementXml(el, wordpos) {
  if (el.kind === 'rest') {
    const dots = el.dots ? ` dots="${el.dots}"` : '';
    return `<rest xml:id="${esc(el.id)}" dur="${el.dur}"${dots}/>`;
  }

  const dots = el.dots ? ` dots="${el.dots}"` : '';
  const tie = el.tie ? ` tie="${esc(el.tie)}"` : '';
  const artic = el.artic && el.artic.length ? ` artic="${esc(el.artic.join(' '))}"` : '';
  const grace = el.grace ? ` grace="${esc(el.grace)}" stem.mod="1slash"` : '';

  if (el.kind === 'chord') {
    const inner = el.notes
      .map((n) => `<note ${noteXml({ ...n, id: n.id || `${el.id}-${n.pname}${n.oct}` }).join(' ')}/>`)
      .join('');
    return `<chord xml:id="${esc(el.id)}" dur="${el.dur}"${dots}${tie}${artic}${grace}>`
      + `${inner}${lyricsXml(el, wordpos)}</chord>`;
  }

  const head = `<note ${noteXml(el).join(' ')} dur="${el.dur}"${dots}${tie}${artic}${grace}`;
  const verses = lyricsXml(el, wordpos);
  return verses ? `${head}>${verses}</note>` : `${head}/>`;
}

/// Wraps runs of elements that share a tuplet into <tuplet>, leaving the rest
/// alone. Consecutive membership is what defines the group.
function voiceBodyXml(voice, wordpos) {
  if (!voice.elements.length) return `<mRest xml:id="${esc(voice.id)}-mrest"/>`;

  const out = [];
  let run = null;

  const flush = () => {
    if (!run) return;
    out.push(`<tuplet num="${run.num}" numbase="${run.numbase}">${run.body.join('')}</tuplet>`);
    run = null;
  };

  for (const [i,el] of voice.elements.entries()) {
    const t = el.tuplet;
    const wp = wordpos && wordpos.get(el.id);
    if (t && run && run.id === t.id) { run.body.push(elementXml(el, wp)); continue; }
    flush();
    if (t) run = { id: t.id, num: t.num, numbase: t.numbase, body: [elementXml(el, wp)] };
    else {
      const edge=beamEdges(voice.elements,i);
      if(edge==='begin') out.push('<beam>');
      out.push(elementXml(el,wp));
      if(edge==='end') out.push('</beam>');
    }
  }
  flush();
  return out.join('');
}

/// Marks that attach to a note but live beside the staff in MEI: ornaments,
/// dynamics, hairpins, slurs and fermatas.
function controlEventsXml(part, mi, staffNumber) {
  const measure = part.measures[mi];
  if (!measure) return '';

  const bits = [];

  for (const voice of measure.voices) {
    const els = voice.elements;

    els.forEach((el, i) => {
      const id = `#${esc(el.id)}`;

      if (el.ornament) {
        const tag = el.ornament === 'turn' ? 'turn'
          : el.ornament === 'trill' ? 'trill' : 'mordent';
        const form = el.ornament === 'mordent-upper' ? ' form="upper"'
          : el.ornament === 'mordent' ? ' form="lower"' : '';
        bits.push(`<${tag} staff="${staffNumber}" startid="${id}" place="above"${form}/>`);
      }

      if (el.fermata) {
        bits.push(`<fermata staff="${staffNumber}" startid="${id}" place="above"/>`);
      }

      if (el.dynam) {
        bits.push(`<dynam staff="${staffNumber}" startid="${id}" place="below">${esc(el.dynam)}</dynam>`);
      }

      if (el.hairpin) {
        // A hairpin runs from here to the next dynamic mark, or to the end of
        // the bar if there is not one.
        let endAt = els.length - 1;
        for (let j = i + 1; j < els.length; j++) {
          if (els[j].dynam) { endAt = j; break; }
        }
        if (endAt > i) {
          bits.push(`<hairpin staff="${staffNumber}" startid="${id}" `
            + `endid="#${esc(els[endAt].id)}" form="${esc(el.hairpin)}" place="below"/>`);
        }
      }

      const end=el.slurEnd?els.slice(i+1).find(n=>n.id===el.slurEnd):els[i+1];
      if (el.slur && end) {
        bits.push(`<slur staff="${staffNumber}" startid="${id}" endid="#${esc(end.id)}"/>`);
      }
    });
  }

  return bits.join('');
}

function clefXml(name) {
  const clef = CLEFS[name];
  if (!clef) return '';
  const dis = clef.dis ? ` dis="${clef.dis}" dis.place="${clef.disPlace || 'below'}"` : '';
  return `<clef shape="${clef.shape}" line="${clef.line}"${dis}/>`;
}

function measureXml(score, mi, wordpos) {
  const staves = score.parts.map((part, pi) => {
    const measure = part.measures[mi];
    if (!measure) return '';
    // A clef change is written at the head of the first voice in this bar.
    const clefChange = measure.clef ? clefXml(measure.clef) : '';
    const layers = measure.voices.map((voice, vi) => (
      `<layer xml:id="${esc(voice.id)}" n="${voice.n}">`
        + `${vi === 0 ? clefChange : ''}${voiceBodyXml(voice, wordpos && wordpos[pi])}</layer>`
    )).join('');
    return `<staff xml:id="${esc(measure.id)}-s${pi + 1}" n="${pi + 1}">${layers}</staff>`;
  }).join('');

  const controls = score.parts
    .map((part, pi) => controlEventsXml(part, mi, pi + 1))
    .join('');

  // A mid-score meter change is emitted as a scoreDef before the bar.
  const first = score.parts[0].measures[mi];
  let pre = '';
  if (first && (first.meter || first.keySig !== null)) {
    const bits = [];
    if (first.meter) bits.push(`meter.count="${first.meter.count}" meter.unit="${first.meter.unit}"`);
    if (first.keySig !== null && first.keySig !== undefined) bits.push(`key.sig="${keySigAttr(first.keySig)}"`);
    if (bits.length) pre = `<scoreDef ${bits.join(' ')}/>`;
  }

  // A tempo mark is a control event inside the bar, and Verovio's timemap
  // reads midi.bpm from it, so playback follows the change for free.
  let tempoXml = '';
  if (first && first.tempo && first.tempo.bpm) {
    const text = first.tempo.text || `♩ = ${first.tempo.bpm}`;
    tempoXml = `<tempo tstamp="1" staff="1" place="above" midi.bpm="${first.tempo.bpm}">`
      + `${esc(text)}</tempo>`;
  }

  const marks = [];
  if (first && first.reh) {
    marks.push(`<reh staff="1" tstamp="1" place="above"><rend fontweight="bold">${esc(first.reh)}</rend></reh>`);
  }
  if (first && first.dir) {
    marks.push(`<dir staff="1" tstamp="1" place="above">${esc(first.dir)}</dir>`);
  }

  const right = first && first.barline ? ` right="${esc(first.barline)}"` : '';

  return `${pre}<measure xml:id="${esc(first ? first.id : `m${mi}`)}" n="${mi + 1}"${right}>`
    + `${staves}${tempoXml}${marks.join('')}${controls}</measure>`;
}

function staffDefXml(part, index) {
  const clef = CLEFS[part.clef] || CLEFS.treble;
  const bits = [
    `xml:id="${esc(part.id)}"`,
    `n="${index + 1}"`,
    'lines="5"',
    `clef.shape="${clef.shape}"`,
    `clef.line="${clef.line}"`,
  ];
  // An octave clef (tenor voice reading treble) is a transposition of the
  // written staff, not of the sound.
  if (clef.dis) {
    bits.push(`clef.dis="${clef.dis}"`);
    bits.push(`clef.dis.place="${clef.disPlace || 'below'}"`);
  }
  return `<staffDef ${bits.join(' ')}>`
    + `<label>${esc(part.name)}</label>`
    + `<labelAbbr>${esc(part.abbr || '')}</labelAbbr>`
    + `</staffDef>`;
}

/// Parts sharing a group are nested inside their own staffGrp, which is what
/// draws the brace on a piano and the bracket down a choir.
function staffGroupsXml(score) {
  let n = 0;
  const runs = staffRuns(score);

  return runs.map((run) => {
    const defs = run.parts.map((part) => staffDefXml(part, n++)).join('');

    if (!run.group || run.parts.length === 0) return defs;

    const style = GROUP_SYMBOLS[run.group.symbol] || GROUP_SYMBOLS.bracket;
    if (!style.symbol) return defs;

    // A group label is centred on the group, which lands on top of a staff
    // name when the staves are also named. So it is only used where the staves
    // have no names of their own - a braced piano, where the brace is the name.
    const named = run.parts.some((part) => (part.name || '').trim());
    const label = run.group.label && !named ? `<label>${esc(run.group.label)}</label>` : '';
    return `<staffGrp symbol="${style.symbol}" bar.thru="${style.barThru}">${label}${defs}</staffGrp>`;
  }).join('');
}

export function scoreToMei(score) {
  const { meterCount, meterUnit, keySig, tempo } = score.scoreDef;

  const staffGrp = staffGroupsXml(score);
  const barCount = Math.max(...score.parts.map((p) => p.measures.length));
  // Once per part, not once per bar: a hyphenated word can cross a barline.
  const wordpos = score.parts.map(wordPositions);
  const measures = Array.from({ length: barCount },
    (_, mi) => measureXml(score, mi, wordpos)).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="4.0.0">
  <meiHead>
    <fileDesc>
      <titleStmt>
        <title>${esc(score.title)}</title>
        ${score.composer ? `<respStmt><persName role="composer">${esc(score.composer)}</persName></respStmt>` : ''}
      </titleStmt>
      <pubStmt/>
    </fileDesc>
  </meiHead>
  <music>
    <body>
      <mdiv>
        <score>
          <scoreDef meter.count="${meterCount}" meter.unit="${meterUnit}" key.sig="${keySigAttr(keySig)}" midi.bpm="${tempo}">
            <staffGrp>${staffGrp}</staffGrp>
          </scoreDef>
          <section>${measures}</section>
        </score>
      </mdiv>
    </body>
  </music>
</mei>`;
}

export { meterAt };
