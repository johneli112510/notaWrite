import { makeNote, makeRest } from '../model/score.js';
import { templateById } from '../model/templates.js';

// Each opening makes an editable copy with fresh score and element IDs.
// Pitch digits are written octaves. A dash marks a quarter rest.
export function practiceExample() {
  const score=templateById('satb-open').build(8);
  score.title='Evening Light';
  score.scoreDef.tempo=88;
  const lines=[
    'e4 g4 c5 b4 a4 g4 f4 e4 d4 f4 a4 g4 e4 d4 c4 - e4 g4 a4 c5 b4 a4 g4 e4 f4 a4 g4 f4 e4 d4 c4 c4',
    'c4 e4 e4 d4 c4 e4 c4 c4 b3 d4 f4 d4 c4 b3 g3 - c4 e4 f4 e4 d4 c4 e4 c4 d4 f4 d4 d4 c4 b3 g3 g3',
    'g4 c5 g4 g4 e4 c5 a4 g4 g4 a4 d5 b4 g4 g4 e4 - g4 c5 c5 g4 g4 e4 c5 g4 a4 d5 b4 g4 g4 g4 e4 e4',
    'c3 c3 c3 g2 a2 c3 f3 c3 g2 d3 d3 g2 c3 g2 c3 - c3 c3 f3 c3 g2 a2 c3 c3 d3 d3 g2 g2 c3 g2 c3 c3'
  ];
  lines.forEach((line,i)=>line.split(' ').forEach((token,j)=>{
    const bar=score.parts[i].measures[Math.floor(j/4)];
    bar.voices[0].elements.push(token==='-'?makeRest({dur:4}):makeNote({pname:token[0],oct:Number(token[1]),dur:4}));
  }));
  return score;
}

// Rehearsal choices are transient. They never modify the score or its history.
const $ = id => document.getElementById(id);
const partName = (p,i) => p.name || ('Staff '+(i+1)+' · '+p.clef);

export function setupPractice(editor,player,ink,play,toast) {
  const dialog=$('rehearsal'), panel=$('practicebar'), error=dialog.querySelector('.problem');
  const first=$('firstbar'), last=$('lastbar'), levels=$('partlevels');
  const preferences=new Map();
  let active=null, rows=[], times=[];
  const count=()=>editor.score.parts[0].measures.length;
  function stop() {
    player.stop();
    player.onEnd?.();
  }
  function range(a,b) {
    first.value=Math.min(a,count());
    last.value=Math.min(b,count());
    describe();
  }
  function describe() {
    error.textContent='';
    $('speedinfo').textContent=Math.round(Number($('rate').value)*100)+'% of written tempo';
  }
  $('fourbars').onclick=()=>range(editor.focusBar+1,editor.focusBar+4);
  $('allbars').onclick=()=>range(1,count());
  $('passage').oninput=describe;

  function redraw() {
    const anySolo=rows.some(r=>r.solo);
    for(const r of rows) {
      r.volume.value=r.level;
      r.output.textContent=r.level+'%';
      r.s.setAttribute('aria-pressed',String(r.solo));
      r.m.setAttribute('aria-pressed',String(r.muted));
      r.audible=!r.muted && (!anySolo || r.solo) && r.level>0;
      r.row.classList.toggle('quiet',!r.audible);
    }
    error.textContent='';
  }
  function makeRow(p,i,saved) {
    const row=document.createElement('div');
    row.className='mixrow';
    row.innerHTML='<span></span><input type="range" min="0" max="100" step="5"><output></output><button type="button">Solo</button><button type="button">Mute</button>';
    const [name,volume,output,s,m]=row.children;
    name.textContent=partName(p,i);
    name.title=name.textContent;
    for(const [el,action] of [[volume,'Volume'],[s,'Solo'],[m,'Mute']])
      el.setAttribute('aria-label',action+' '+name.textContent);
    const r={id:p.id,row,volume,output,s,m,name:name.textContent,level:100,solo:false,muted:false,...saved};
    volume.oninput=()=>{r.level=Number(volume.value);redraw();};
    s.onclick=()=>{r.solo=!r.solo;if(r.solo)r.muted=false;redraw();};
    m.onclick=()=>{r.muted=!r.muted;if(r.muted)r.solo=false;redraw();};
    levels.append(row);
    return r;
  }
  function reset(focus) {
    for(const r of rows) {
      r.level=focus && r.id!==editor.activePartId?25:100;
      r.solo=false;
      r.muted=false;
    }
    redraw();
  }
  $('allparts').onclick=()=>reset(false);
  $('focuspart').onclick=()=>reset(true);
  function open() {
    if(ink.current || ink.strokes.length) return toast('Convert or clear your ink before practice');
    if($('play').disabled) return;
    stop();
    const score=editor.score, saved=preferences.get(score.id);
    first.max=last.max=count();
    $('cycle').checked=saved?.loop??true;
    $('rate').value=saved?.rate||'1';
    if(saved)range(saved.a,saved.b);
    else $('fourbars').click();
    levels.replaceChildren();
    rows=score.parts.map((p,i)=>makeRow(p,i,saved?.mix.get(p.id)));
    const focused=rows.find(r=>r.id===editor.activePartId)||rows[0];
    $('focuspart').hidden=rows.length<2;
    $('focuspart').textContent='Focus '+focused.name;
    redraw();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  $('practice').onclick=$('reconfigure').onclick=open;
  $('endpractice').onclick=stop;
  $('passage').onsubmit=async event=>{
    event.preventDefault();
    const score=editor.score, a=Number(first.value), b=Number(last.value);
    if(b<a) {error.textContent='Last bar must be at least '+a+'.';return;}
    if(!rows.some(r=>r.audible)) {error.textContent='Raise a staff level or reset the mixer.';return;}
    const map=editor.engraver.timemap;
    const barIds=new Map(score.parts[0].measures.map((bar,i)=>[bar.id,i+1]));
    const markers=map.filter(t=>barIds.has(t.measureOn)).map(t=>({bar:barIds.get(t.measureOn),ms:t.tstamp||0}));
    const start=markers.findIndex(t=>t.bar===a);
    const finish=markers.findIndex((t,i)=>i>=start && t.bar===b);
    const fromMs=markers[start]?.ms, untilMs=markers[finish+1]?.ms??map.at(-1)?.tstamp;
    if(start<0||finish<start||!(untilMs>fromMs)) {
      error.textContent='This range has no timed bars. Try another passage.';
      return;
    }
    times=markers.slice(start,finish+1);
    const rate=$('rate').value, loop=$('cycle').checked;
    const mix=new Map(rows.map(r=>[r.id,r.audible?r.level/100:0]));
    preferences.set(score.id,{a,b,rate,loop,mix:new Map(rows.map(({id,level,solo,muted})=>[id,{level,solo,muted}]))});
    dialog.close();
    const ok=await play(fromMs,{untilMs,speed:Number(rate),loop,mix});
    if(!ok || !player.playing) return;
    active={fromMs,untilMs};
    const heard=rows.filter(r=>r.audible);
    $('mixsummary').textContent=(heard.length===1?heard[0].name:heard.length+' staves')+' · '+Math.round(Number(rate)*100)+'%';
    $('reconfigure').textContent=(loop?'↻ ':'')+(a===b?'Bar '+a:'Bars '+a+'–'+b);
    panel.hidden=false;
    tick(fromMs);
  };
  function tick(ms) {
    if(!active) return;
    if(ms==null) {
      panel.hidden=true;
      active=null;
      return;
    }
    $('passprogress').value=(ms-active.fromMs)/(active.untilMs-active.fromMs);
    let current=times[0];
    for(const marker of times) {
      if(marker.ms>ms) break;
      current=marker;
    }
    if(active.bar!==current.bar) {
      active.bar=current.bar;
      $('where').textContent='Bar '+current.bar;
    }
  }
  editor.history.onChange(()=>{if(active)stop();});
  return {tick};
}
