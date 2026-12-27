import {setupPersonal} from './personal.js';
import {staffGeometry} from '../render/engraver.js';
import {describe} from './inkcanvas.js';
import {clefAt} from '../model/score.js';
import {setupReview} from './review.js';
import { InkCanvas } from './inkcanvas.js';

export function setupPencil(editor, toast) {
  const get = id => document.getElementById(id);
  const toggle = get('pencil'), bar = get('inkbar'), status = get('inkstatus');
  const ink = new InkCanvas({container:editor.container, editor,
    onResult: result => { status.textContent = result.message; status.scrollLeft = 0; }});
  const timing = get('timing');
  ink.changed = () => {
    const empty = !ink.strokes.length;
    for (const id of ['clearink','backstroke','convert','editink']) get(id).disabled = empty;
    if(empty && ink.continuous)status.textContent='Write across bars on one staff · '+(ink.autoContinuous?'pause 3 s to apply':'tap Edit reading to check');
    else if (empty) status.textContent = ink.sketch ? (ink.autoPhrase?'Draw notes and beams. Pause 2.2 s to convert.':'Write noteheads and stems. Slur to finish or tap Convert.') : 'Draw a notehead and stem on the staff.';
  };
  try { timing.value=localStorage.getItem('notawrite.inkTiming')||'850'; } catch {}
  if(!timing.value)timing.value='850';
  let previous='850';
  timing.onchange = () => {
    const continuous=Number(timing.value)<=-3;
    const sketch=!continuous && Number(timing.value)<0;
    if((sketch!==!!ink.sketch || continuous!==!!ink.continuous) && (ink.current || ink.strokes.length)){
      timing.value=previous;
      return toast('Finish your ink before changing the layout');
    }
    previous=timing.value;
    ink.autoPhrase=previous==='-2';
    ink.continuous=continuous;
    ink.autoContinuous=previous==='-4';
    try{localStorage.setItem('notawrite.inkTiming',previous);}catch{}
    ink.sketch=sketch;
    ink.pause=sketch||continuous?0:Number(timing.value);
    if(ink.enabled && editor.wideBars!==sketch){editor.wideBars=sketch;editor.render();ink.resize();}
    ink.schedule();
  };
  timing.onchange();
  // Retain one in-memory example only. Avoid serializing score objects.
  let lastSample=null;
  ink.saveReading=items=>{
    const strokes=ink.strokes.map(stroke=>stroke.map(({x,y,p})=>[+x.toFixed(2),+y.toFixed(2),+p.toFixed(2)]));
    const staff=[];
    for(const el of editor.container.querySelectorAll('g.staff')){
      const b=el.getBoundingClientRect();
      if(!strokes.some(line=>line.some(([x,y])=>x>=b.left-8&&x<=b.right+8&&y>b.top-b.height&&y<b.bottom+b.height)))continue;
      const geo=staffGeometry(el),m=el.getScreenCTM();
      if(geo&&m)staff.push({left:b.left,right:b.right,bottomLine:geo.bottomY*m.d+m.f,gap:geo.gap*m.d});
    }
    lastSample={version:'0.9.7',mode:timing.value,strokes,staff,
      readings:items.map(({result:r})=>({reading:describe(r),clef:r?.part?clefAt(r.part,r.mi):null,slur:!!r?.phraseSlur}))};
  };
  get('penhelp').onclick=()=>{
    clearTimeout(ink.timer);
    if(ink.strokes.length)ink.saveReading(ink.readings());
    get('inksample').disabled=!lastSample;
    get('inksample').textContent=ink.strokes.length?'Save current ink sample':'Save last ink sample';
    get('writing').showModal();
  };
  get('writing').addEventListener('close',()=>{
    if(ink.strokes.length)status.textContent='Continue writing or tap Convert';
  });
  get('inksample').onclick=async()=>{
    if(!lastSample)return;
    const file=new File([JSON.stringify(lastSample)],'notaWrite-ink-'+Date.now()+'.json',{type:'application/json'});
    try{
      if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file]});return;}
    }catch(e){if(e.name==='AbortError')return;}
    const a=document.createElement('a');
    a.download=file.name;
    a.href=URL.createObjectURL(file);
    get('writing').append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  get('clearink').onclick = () => ink.discard();
  get('backstroke').onclick = () => { ink.strokes.pop(); ink.redraw(); ink.schedule(); };
  get('convert').onclick = () => ink.finish(true);
  setupReview(ink);
  setupPersonal(ink);
  toggle.disabled = false;
  toggle.onclick = async () => {
    if (ink.strokes.length || ink.current) return toast('Convert or clear your ink first');
    toggle.disabled = true;
    try {
      if (!ink.enabled) await ink.load();
      const on = !ink.enabled;
      bar.hidden = !on;
      toggle.setAttribute('aria-pressed', String(on));
      document.body.classList.toggle('is-writing', on);
      for(const pad of document.querySelectorAll('.pal--durations [data-dur]')) pad.disabled=on;
      ink.setEnabled(on);
      if(ink.sketch){editor.wideBars=on;editor.render();ink.resize();}
      editor.onStateChange(editor);
      ink.changed();
    } catch { toast('Pencil model unavailable. Reconnect and try again.'); }
    finally { toggle.disabled = false; }
  };
  editor.history.onChange(() => {
    if (ink.current || ink.strokes.length) {
      ink.discard();
      status.textContent = 'Score changed · redraw on the updated staff';
    }
  });
  new ResizeObserver(() => ink.resize()).observe(editor.container);
  return ink;
}
