import {describe} from './inkcanvas.js';
import {fromDiatonicIndex,diatonicIndex} from '../model/score.js';

const $=id=>document.getElementById(id);
function select(host,label,choices,value) {
  const field=document.createElement('label'),menu=document.createElement('select');
  field.textContent=label;
  for(const [v,name] of choices)menu.add(new Option(name,v));
  menu.value=value;
  field.append(menu);
  host.append(field);
  return menu;
}
function pitchRow(host,note) {
  const row=document.createElement('div');
  row.className='pitchline';
  host.append(row);
  const positions=Array.from({length:36},(_,i)=>{
    const n=fromDiatonicIndex(49-i);
    return [49-i,n.pname.toUpperCase()+n.oct];
  });
  const pitch=select(row,'Pitch',positions,diatonicIndex(note.pname,note.oct));
  const sign=select(row,'Accidental',[['','Key signature'],['s','♯ Sharp'],['f','♭ Flat'],['n','♮ Natural'],['ss','Double sharp'],['ff','Double flat']],note.accid||'');
  return ()=>({...fromDiatonicIndex(+pitch.value),accid:sign.value||null});
}
function buildRow(ink,item,i) {
  const {result,group}=item;
  const r=result?.dur?result:ink.recognizer.read(group,{fallback:true});
  if(!r?.dur)return null;
  const card=document.createElement('fieldset'),title=document.createElement('legend');
  $('readings').append(card);
  card.append(title);
  const top=document.createElement('div');
  top.className='pitchline';
  card.append(top);
  const type=select(top,'Symbol',r.kind==='chord'?[['chord','Chord'],['rest','Rest']]:[['note','Note'],['rest','Rest']],r.kind);
  const dur=select(top,'Duration',[[1,'Whole'],[2,'Half'],[4,'Quarter'],[8,'Eighth'],[16,'16th'],[32,'32nd'],[64,'64th']],r.dur);
  const pitches=document.createElement('div');
  card.append(pitches);
  const inputs=(r.notes || [r.pname?r:{pname:'c',oct:4}]).map(n=>pitchRow(pitches,n));
  const toggles=document.createElement('div');
  toggles.className='inkchecks';
  toggles.innerHTML='<label><input type="checkbox"> Dotted</label><label><input type="checkbox"> Keep beam</label>';
  const [dot,beam]=toggles.querySelectorAll('input');
  dot.checked=!!r.dots;
  beam.checked=!!r.beam;
  card.append(toggles);
  const get=()=>{
    const next={...r,kind:type.value,dur:+dur.value,dots:dot.checked?1:0,corrected:false};
    if(next.kind==='chord')next.notes=inputs.map(read=>read());
    else if(next.kind==='note')Object.assign(next,inputs[0]());
    else {delete next.notes;delete next.pname;}
    if(!beam.checked || next.kind==='rest' || ![8,16].includes(next.dur))delete next.beam;
    return {group,result:next};
  };
  function refresh(){
    pitches.hidden=type.value==='rest';
    beam.parentElement.hidden=!r.beam || pitches.hidden || ![8,16].includes(+dur.value);
    title.textContent=(i+1)+' · Bar '+(r.mi+1)+' · '+describe(get().result);
  }
  card.onchange=refresh;
  refresh();
  return get;
}

export function setupReview(ink) {
  $('editink').onclick=()=>{
    if(!ink.strokes.length || ink.current)return;
    clearTimeout(ink.timer);
    const dialog=$('inkreview'),error=$('reviewerror');
    error.textContent='';
    $('readings').replaceChildren();
    const entries=ink.readings().map((item,i)=>buildRow(ink,item,i));
    $('applyink').disabled=!entries.length || entries.some(f=>!f);
    if($('applyink').disabled)error.textContent='Place each symbol on a staff and try again.';
    $('reviewform').onsubmit=e=>{
      e.preventDefault();
      const items=entries.map(read=>read());
      for(const {result:r} of items) {
        if(r.notes && new Set(r.notes.map(n=>n.pname+n.oct)).size!==r.notes.length) {
          error.textContent='Choose distinct pitches for each chord tone.';return;
        }
        if(r.beam && items.filter(it=>it.result.beam===r.beam).some(it=>it.result.dur!==r.dur)) {
          error.textContent='Use the same duration across a beam or turn off Keep beam.';return;
        }
      }
      ink.finish(true,items);
      if(ink.strokes.length)error.textContent=$('inkstatus').textContent;
      else dialog.close();
    };
    dialog.showModal();
    dialog.scrollTop=0;
  };
}
