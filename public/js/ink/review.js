import {checkBars,previewNotes} from './check.js';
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
  const controls=document.createElement('div');
  controls.className='pitchSteps';
  for(const step of [-1,1]){
    const button=document.createElement('button');
    button.type='button';button.textContent=step<0?'↓':'↑';
    button.className='btn';
    button.setAttribute('aria-label',step<0?'Lower pitch one staff step':'Raise pitch one staff step');
    button.onclick=()=>{
      pitch.value=String(Math.max(14,Math.min(49,+pitch.value+step)));
      pitch.dispatchEvent(new Event('change',{bubbles:true}));
    };
    controls.append(button);
  }
  row.append(controls);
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
  get.setValue=v=>{dur.value=String(v.dur);dot.checked=!!v.dots;refresh();};
  return get;
}

export function setupReview(ink) {
  $('editink').onclick=()=>{
    if(!ink.strokes.length || ink.current)return;
    clearTimeout(ink.timer);
    const dialog=$('inkreview'),error=$('reviewerror');
    error.textContent='';
    $('readings').replaceChildren();
    const source=ink.readings();
    const failure=ink.continuous&&source.find(i=>!i.result?.dur);
    if(failure){ink.onResult({message:failure.result.reason});return;}
    const entries=source.map((item,i)=>buildRow(ink,item,i));
    const invalid=!entries.length||entries.some(f=>!f);
    const player=window.notaWrite.playback,listen=$('hearInk');
    let listening=false,timer=null;
    const stop=()=>{
      clearTimeout(timer);
      if(listening&&!player.playing)player.stop(true);
      listening=false;listen.textContent='▶ Listen';
    };
    const read=()=>entries.map(f=>f());
    function refresh(){
      stop();
      const host=$('rhythmRows');
      host.replaceChildren();
      $('applyink').disabled=invalid;
      listen.disabled=invalid;
      error.textContent=invalid?'Place each symbol on a staff and try again.':'';
      if(invalid)return;
      const items=read();
      const rows=checkBars(ink.editor.score,items);
      for(const r of rows){
        const block=document.createElement('div');
        block.className='rhythmCheck'+(r.over?' over':'');
        const label=document.createElement('strong'),summary=document.createElement('span');
        label.textContent=r.label;summary.textContent=r.summary;
        const meter=document.createElement('div');
        meter.className='rhythmMeter';
        const fill=document.createElement('i');
        fill.style.width=Math.min(100,r.ratio*100)+'%';
        meter.append(fill);block.append(label,summary,meter);
        for(const fix of r.suggestions){
          const button=document.createElement('button');
          button.className='btn rhythmFix';button.type='button';button.textContent=fix.label;
          button.onclick=()=>{fix.indices.forEach(i=>entries[i].setValue(fix.value));refresh();};
          block.append(button);
        }
        if(ink.continuous){
          const redraw=document.createElement('button');
          redraw.type='button';redraw.className='btn rhythmFix';
          redraw.textContent='Redraw bar '+(r.mi+1);
          redraw.onclick=()=>{
            if(!confirm('Remove the handwriting in bar '+(r.mi+1)+'? Other ink stays. Unapplied review edits will reset.'))return;
            stop();
            const removed=new Set(source[r.indices[0]].barLines);
            ink.strokes=ink.strokes.filter(line=>!removed.has(line));
            clearTimeout(ink.timer);
            ink.redraw();ink.changed();dialog.close();
            ink.onResult({message:'Redraw bar '+(r.mi+1)+' · other ink kept'});
          };
          block.append(redraw);
        }
        host.append(block);
        if(r.over){
          $('applyink').disabled=true;
          error.textContent=r.room.num?'Choose a suggested duration or adjust the reading below.':'This voice is full. Go back to ink and use an open bar.';
        }
      }
      listen.disabled=items.every(i=>i.result.kind==='rest');
      $('hearHint').textContent=listen.disabled?'Only rests in this reading.':(ink.continuous?'New ink only · pauses follow barlines.':'Preview in reading order at score tempo.');
    }
    listen.onclick=async()=>{
      if(listening){stop();return;}
      if(player.playing){$('hearHint').textContent='Stop score playback first.';return;}
      if(!player.volume){$('hearHint').textContent='Raise the volume in Sound.';return;}
      const {notes,seconds}=previewNotes(ink.editor.score,read());
      listening=true;listen.textContent='■ Stop';
      try{
        await player.preview(notes);
        if(listening)timer=setTimeout(stop,seconds*1000+400);
      }catch{stop();$('hearHint').textContent='Check Sound → Test sound.';}
    };
    dialog.onclose=stop;
    $('readings').onchange=refresh;
    refresh();
    $('reviewform').onsubmit=e=>{
      e.preventDefault();
      if($('applyink').disabled)return;
      stop();
      const items=read();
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
