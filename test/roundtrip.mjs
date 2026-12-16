import { parseHTML, DOMParser as LDOMParser } from 'linkedom';
globalThis.DOMParser = LDOMParser;

import verovio from 'verovio';
const S = await import('../public/js/model/score.js');
const { scoreToMei } = await import('../public/js/render/mei.js');
const { scoreToMusicXML, musicXmlToScore } = await import('../public/js/render/musicxml.js');

// Build a score with most of the features the exporter must carry.
const score = S.makeScore({ title: 'Round trip', composer: 'E. Ardales' });
score.scoreDef.keySig = -2;
score.scoreDef.meterCount = 3;
score.scoreDef.meterUnit = 4;
score.parts[0].clef = 'treble';

const v = score.parts[0].measures[0].voices[0];
v.elements.push(S.makeNote({ pname: 'b', oct: 4, dur: 4, accid: 'f' }));
v.elements.push(S.makeNote({ pname: 'a', oct: 4, dur: 8 }));
v.elements.push(S.makeNote({ pname: 'g', oct: 4, dur: 8, dots: 0 }));
v.elements.push(S.makeRest({ dur: 4 }));

const v2 = score.parts[0].measures[1].voices[0];
v2.elements.push(S.makeChord({ notes: [{pname:'e',oct:4,accid:null},{pname:'g',oct:4,accid:null},{pname:'b',oct:4,accid:'f'}], dur: 2, dots: 1 }));

const xml = scoreToMusicXML(score);
console.log('musicxml bytes:', xml.length);

const back = musicXmlToScore(xml);
console.log('title:', back.title, '| composer:', back.composer);
console.log('keySig:', back.scoreDef.keySig, '| meter:', back.scoreDef.meterCount + '/' + back.scoreDef.meterUnit);
console.log('parts:', back.parts.length, '| measures:', back.parts[0].measures.length);
const rv = back.parts[0].measures[0].voices[0].elements;
console.log('bar1:', rv.map(e => e.kind === 'rest' ? `rest/${e.dur}` : `${e.pname}${e.accid||''}${e.oct}/${e.dur}${'.'.repeat(e.dots)}`).join(' '));
const rv2 = back.parts[0].measures[1].voices[0].elements;
console.log('bar2:', rv2.map(e => e.kind === 'chord' ? `chord[${e.notes.map(n=>n.pname+(n.accid||'')+n.oct).join('+')}]/${e.dur}${'.'.repeat(e.dots)}` : e.kind).join(' '));

// The imported score must still engrave.
await new Promise((res) => { verovio.module.onRuntimeInitialized = res; });
const tk = new verovio.toolkit();
tk.setOptions({ scale: 40, pageWidth: 1600, adjustPageHeight: true, footer:'none', header:'none', svgViewBox:true, svgHtml5:true });
const ok = tk.loadData(scoreToMei(back));
console.log('reimported score engraves:', !!ok, '| verovio log:', tk.getLog().trim() || '(clean)');
