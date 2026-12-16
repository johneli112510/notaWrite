import verovio from 'verovio';
await new Promise(r => { verovio.module.onRuntimeInitialized = r; });
const tk = new verovio.toolkit();
tk.setOptions({ scale: 40, pageWidth: 2400, adjustPageHeight: true, footer:'none', header:'none', svgViewBox:true, svgHtml5:true });

// Hand-written MEI probing exactly the features asked for: a meter change, a
// key change, a clef change and two tempo marks in one score.
const mei = `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="4.0.0">
 <meiHead><fileDesc><titleStmt><title>probe</title></titleStmt><pubStmt/></fileDesc></meiHead>
 <music><body><mdiv><score>
  <scoreDef meter.count="4" meter.unit="4" key.sig="0" midi.bpm="60">
   <staffGrp><staffDef xml:id="p1" n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp>
  </scoreDef>
  <section>
   <measure xml:id="m1" n="1">
     <staff n="1"><layer n="1"><note pname="c" oct="4" dur="4"/><note pname="d" oct="4" dur="4"/><note pname="e" oct="4" dur="4"/><note pname="f" oct="4" dur="4"/></layer></staff>
     <tempo tstamp="1" staff="1" place="above" midi.bpm="60">Adagio</tempo>
   </measure>
   <scoreDef meter.count="3" meter.unit="4" key.sig="2s"/>
   <measure xml:id="m2" n="2">
     <staff n="1"><layer n="1"><note pname="g" oct="4" dur="4"/><note pname="a" oct="4" dur="4"/><note pname="b" oct="4" dur="4"/></layer></staff>
     <tempo tstamp="1" staff="1" place="above" midi.bpm="160">Allegro</tempo>
   </measure>
   <scoreDef meter.count="6" meter.unit="8" key.sig="3f"/>
   <measure xml:id="m3" n="3">
     <staff n="1"><layer n="1"><clef shape="F" line="4"/><note pname="c" oct="3" dur="8"/><note pname="d" oct="3" dur="8"/><note pname="e" oct="3" dur="8"/><note pname="f" oct="3" dur="8"/><note pname="g" oct="3" dur="8"/><note pname="a" oct="3" dur="8"/></layer></staff>
   </measure>
  </section>
 </score></mdiv></body></music>
</mei>`;

console.log('loadData:', !!tk.loadData(mei));
const svg = tk.renderToSVG(1);
console.log('verovio log:', tk.getLog().trim() || '(clean)');
console.log('meterSig drawn:', (svg.match(/class="meterSig"/g)||[]).length);
console.log('keySig drawn:', (svg.match(/class="keySig"/g)||[]).length);
console.log('clef drawn:', (svg.match(/class="clef"/g)||[]).length);
console.log('tempo drawn:', (svg.match(/class="tempo"/g)||[]).length);
const tm = tk.renderToTimemap({ includeMeasures: true });
const stamps = tm.map(e=>e.tstamp);
console.log('timemap stamps (ms):', stamps.map(Math.round).join(' '));
// At 60bpm a crotchet is 1000ms; at 160 it is 375ms. If tempo marks are honoured
// the gaps shrink after bar 1.
const gaps = stamps.slice(1).map((t,i)=>Math.round(t-stamps[i]));
console.log('gaps between onsets:', gaps.join(' '));
