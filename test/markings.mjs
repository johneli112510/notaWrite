import verovio from 'verovio';
await new Promise(r => { verovio.module.onRuntimeInitialized = r; });
const tk = new verovio.toolkit();
tk.setOptions({ scale:40, pageWidth:3000, adjustPageHeight:true, footer:'none', header:'none', svgViewBox:true, svgHtml5:true });

const mei = `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="4.0.0">
 <meiHead><fileDesc><titleStmt><title>markings</title></titleStmt><pubStmt/></fileDesc></meiHead>
 <music><body><mdiv><score>
  <scoreDef meter.count="4" meter.unit="4" key.sig="0" midi.bpm="90">
   <staffGrp><staffDef n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp>
  </scoreDef>
  <section>
   <measure n="1">
    <staff n="1"><layer n="1">
      <note xml:id="n1" pname="c" oct="5" dur="4" artic="stacc"/>
      <note xml:id="n2" pname="d" oct="5" dur="4" artic="acc"/>
      <note xml:id="n3" pname="e" oct="5" dur="4" artic="ten"/>
      <note xml:id="n4" pname="f" oct="5" dur="4" artic="marc"/>
    </layer></staff>
    <dynam tstamp="1" staff="1" place="below">pp</dynam>
    <hairpin tstamp="1" tstamp2="0m+4" staff="1" form="cres" place="below"/>
    <fermata tstamp="4" staff="1" place="above"/>
   </measure>
   <measure n="2">
    <staff n="1"><layer n="1">
      <note xml:id="n5" pname="g" oct="5" dur="4"/>
      <note xml:id="n6" pname="a" oct="5" dur="4"/>
      <note xml:id="n7" pname="b" oct="5" dur="4"/>
      <note xml:id="n8" pname="c" oct="6" dur="4"/>
    </layer></staff>
    <trill tstamp="1" staff="1" startid="#n5" place="above"/>
    <mordent tstamp="2" staff="1" startid="#n6" place="above" form="lower"/>
    <turn tstamp="3" staff="1" startid="#n7" place="above"/>
    <slur startid="#n5" endid="#n8" curvedir="above"/>
    <dynam tstamp="1" staff="1" place="below">ff</dynam>
    <dir tstamp="1" staff="1" place="above">rit.</dir>
   </measure>
   <measure n="3" right="rptend">
    <staff n="1"><layer n="1">
      <tuplet num="3" numbase="2">
        <note pname="c" oct="5" dur="4"/><note pname="d" oct="5" dur="4"/><note pname="e" oct="5" dur="4"/>
      </tuplet>
      <note pname="f" oct="5" dur="4"/>
    </layer></staff>
    <reh tstamp="1" staff="1" place="above">A</reh>
   </measure>
  </section>
 </score></mdiv></body></music>
</mei>`;

console.log('loadData:', !!tk.loadData(mei));
const svg = tk.renderToSVG(1);
console.log('verovio log:', tk.getLog().trim() || '(clean)');
for (const cls of ['artic','dynam','hairpin','fermata','trill','mordent','turn','slur','dir','tuplet','reh','barLine']) {
  const n = (svg.match(new RegExp(`class="${cls}`, 'g')) || []).length;
  console.log(`  ${cls.padEnd(9)} ${n > 0 ? 'rendered x' + n : 'NOT RENDERED'}`);
}
