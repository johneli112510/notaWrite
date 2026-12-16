import verovio from 'verovio';
const S = await import('../public/js/model/score.js');
const { scoreToMei } = await import('../public/js/render/mei.js');

const choir = S.makeGroup({ label: 'Choir', symbol: 'bracket' });
const piano = S.makeGroup({ label: 'Piano', symbol: 'brace' });
const score = S.makeScore({
  title: 'SATB with accompaniment',
  groups: [choir, piano],
  parts: [
    S.makePart({ name: 'Soprano', abbr: 'S.', clef: 'treble', groupId: choir.id, measures: 2 }),
    S.makePart({ name: 'Alto', abbr: 'A.', clef: 'treble', groupId: choir.id, measures: 2 }),
    S.makePart({ name: 'Tenor', abbr: 'T.', clef: 'treble8vb', groupId: choir.id, measures: 2 }),
    S.makePart({ name: 'Bass', abbr: 'B.', clef: 'bass', groupId: choir.id, measures: 2 }),
    S.makePart({ name: 'Piano', abbr: 'Pno.', clef: 'treble', groupId: piano.id, measures: 2 }),
    S.makePart({ name: '', abbr: '', clef: 'bass', groupId: piano.id, measures: 2 }),
  ],
});
// a note in each voice so the staves are not empty
score.parts.forEach((p, i) => {
  p.measures[0].voices[0].elements.push(S.makeNote({ pname: ['c','e','g','c','e','c'][i], oct: [5,4,4,3,4,2][i], dur: 4 }));
});

const mei = scoreToMei(score);
await new Promise((r) => { verovio.module.onRuntimeInitialized = r; });
const tk = new verovio.toolkit();
tk.setOptions({ scale: 40, pageWidth: 2000, adjustPageHeight: true, footer:'none', header:'none', svgViewBox:true, svgHtml5:true });
console.log('loadData:', !!tk.loadData(mei));
const svg = tk.renderToSVG(1);
console.log('staves rendered:', (svg.match(/class="staff"/g) || []).length);
console.log('brace present:', svg.includes('grpSym') || svg.includes('brace') ? 'yes' : 'check');
console.log('bracket/brace symbols:', (svg.match(/class="grpSym[^"]*"/g) || []).join(', ') || '(none found)');
console.log('labels:', (svg.match(/>(Soprano|Alto|Tenor|Bass|Piano)</g) || []).map(x=>x.slice(1,-1)).join(','));
console.log('verovio log:', tk.getLog().trim() || '(clean)');
