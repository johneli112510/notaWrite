// Model to MEI. Verovio is MEI-native, so this is the rendering path.
// Every note carries its model id as xml:id, which is how a click on the
// rendered SVG finds its way back to the object that drew it.

import { meterAt } from '../model/score.js';
import { CLEFS } from '../model/score.js';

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

function elementXml(el) {
  if (el.kind === 'rest') {
    const dots = el.dots ? ` dots="${el.dots}"` : '';
    return `<rest xml:id="${esc(el.id)}" dur="${el.dur}"${dots}/>`;
  }

  if (el.kind === 'chord') {
    const dots = el.dots ? ` dots="${el.dots}"` : '';
    const tie = el.tie ? ` tie="${esc(el.tie)}"` : '';
    const inner = el.notes
      .map((n) => `<note ${noteXml({ ...n, id: n.id || `${el.id}-${n.pname}${n.oct}` }).join(' ')}/>`)
      .join('');
    return `<chord xml:id="${esc(el.id)}" dur="${el.dur}"${dots}${tie}>${inner}</chord>`;
  }

  const dots = el.dots ? ` dots="${el.dots}"` : '';
  const tie = el.tie ? ` tie="${esc(el.tie)}"` : '';
  const artic = el.artic && el.artic.length ? ` artic="${esc(el.artic.join(' '))}"` : '';
  return `<note ${noteXml(el).join(' ')} dur="${el.dur}"${dots}${tie}${artic}/>`;
}

function measureXml(score, mi) {
  const staves = score.parts.map((part, pi) => {
    const measure = part.measures[mi];
    if (!measure) return '';
    const layers = measure.voices.map((voice) => {
      const body = voice.elements.length
        ? voice.elements.map(elementXml).join('')
        // An empty bar still needs something, or Verovio collapses it.
        : `<mRest xml:id="${esc(voice.id)}-mrest"/>`;
      return `<layer xml:id="${esc(voice.id)}" n="${voice.n}">${body}</layer>`;
    }).join('');
    return `<staff xml:id="${esc(measure.id)}-s${pi + 1}" n="${pi + 1}">${layers}</staff>`;
  }).join('');

  // A mid-score meter change is emitted as a scoreDef before the bar.
  const first = score.parts[0].measures[mi];
  let pre = '';
  if (first && (first.meter || first.keySig !== null)) {
    const bits = [];
    if (first.meter) bits.push(`meter.count="${first.meter.count}" meter.unit="${first.meter.unit}"`);
    if (first.keySig !== null && first.keySig !== undefined) bits.push(`key.sig="${keySigAttr(first.keySig)}"`);
    if (bits.length) pre = `<scoreDef ${bits.join(' ')}/>`;
  }

  return `${pre}<measure xml:id="${esc(first ? first.id : `m${mi}`)}" n="${mi + 1}">${staves}</measure>`;
}

export function scoreToMei(score) {
  const { meterCount, meterUnit, keySig, tempo } = score.scoreDef;

  const staffDefs = score.parts.map((part, i) => {
    const clef = CLEFS[part.clef] || CLEFS.treble;
    return `<staffDef xml:id="${esc(part.id)}" n="${i + 1}" lines="5" `
      + `clef.shape="${clef.shape}" clef.line="${clef.line}">`
      + `<label>${esc(part.name)}</label>`
      + `<labelAbbr>${esc(part.abbr || '')}</labelAbbr>`
      + `</staffDef>`;
  }).join('');

  const barCount = Math.max(...score.parts.map((p) => p.measures.length));
  const measures = Array.from({ length: barCount }, (_, mi) => measureXml(score, mi)).join('');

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
            <staffGrp${score.parts.length > 1 ? ' symbol="bracket" bar.thru="false"' : ''}>${staffDefs}</staffGrp>
          </scoreDef>
          <section>${measures}</section>
        </score>
      </mdiv>
    </body>
  </music>
</mei>`;
}

export { meterAt };
