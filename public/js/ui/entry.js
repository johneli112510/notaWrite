import {barCapacity,roomInBar,diatonicIndex,findElement,findMeasure,makeNote,elementDuration,findBarWithRoom,clefAt,fromDiatonicIndex} from '../model/score.js';
import {staffGeometry,toStaffSpace} from '../render/engraver.js';

const $=id=>document.getElementById(id);
const ns='http://www.w3.org/2000/svg';
function svg(parent,tag,attrs) {
  const el=document.createElementNS(ns,tag);
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
  parent.append(el);
  return el;
}
export function setupEntry(ed,ink,toast){
  const sheet=ed.container;
  const selected=()=>ed.selection && findElement(ed.score,ed.selection);
  const mode=$('entrymode');
  const ghost=()=>sheet.querySelector('.entryGhost')?.remove();
  const reset=()=>{ed.replacing=false;mode.value='insert';};
  ed.cancelReplace=reset;
  mode.onchange=()=>{
    ed.replacing=mode.value==='replace';
    if(ed.replacing){ed.armed.chord=false;ed.armed.rest=false;ed.fresh=null;}
    if(ed.replacing&&!selected())toast('Select a note or rest, then enter its new pitch');
    ed.onStateChange(ed);
  };
  $('shortValues').onclick=()=>{
    const open=sheet.ownerDocument.body.classList.toggle('shortValues');
    $('shortValues').setAttribute('aria-expanded',String(open));
    $('shortValues').textContent=open?'Less':'More';
  };
  ed.entryTarget=(part,mi,vi,index)=>{
    const h=selected();
    if(!ed.replacing)return null;
    if(!h||h.part!==part||h.mi!==mi||h.vi!==vi||h.element.kind==='chord'){
      toast('Select a single note or rest on this staff first');return false;
    }
    return h;
  };
  ed.enter=(part,mi,vi,index,note)=>{
    const h=ed.entryTarget(part,mi,vi,index);
    if(h===false)return;
    let placed;
    if(h){
      const old=h.element;
      if(note.kind==='rest'){toast('Choose a pitch to replace this note');return;}
      // Keep the event identity, timing, lyrics, and any attached marks.
      const element={...note,...old,kind:'note',pname:note.pname,oct:note.oct,accid:note.accid};
      ed.history.transact(()=>{
        ed.history.do({type:'removeElement',partId:part.id,mi,vi,index:h.ei});
        ed.history.do({type:'insertElement',partId:part.id,mi,vi,index:h.ei,element});
      });
      note=element;
      placed={mi,vi,index:h.ei};
      reset();
    }else if(index<(part.measures[mi].voices[vi]?.elements.length||0) &&
      roomInBar(ed.score,part,mi,vi).lt(elementDuration(note))){
      placed=insertInside(ed,part,mi,vi,index,note,toast);
    }else placed=ed.placeElement(part,mi,vi,index,note);
    if(!placed)return;
    ed.focusedBar=placed.mi;
    ed.activePartId=part.id;
    ed.activeVoice=placed.vi;
    ed.selectedHead=null;
    ed.fresh=ed.selection=note.id;
    ed.render();
    sheet.querySelector('.entryCursor')?.scrollIntoView({block:'nearest',inline:'nearest'});
    return placed;
  };
  ed.typePitch=letter=>{
    const h=selected(),part=h?.part||ed.score.parts.find(p=>p.id===ed.activePartId)||ed.score.parts[0];
    const mi=ed.focusBar,vi=ed.activeVoice,voices=part.measures[mi].voices;
    if(vi>voices.length)return toast('Add the previous voice first');
    const last=h?.element||voices[vi]?.elements.at(-1);
    const base=last?.notes?.[0]||last;
    const start=base?.pname?diatonicIndex(base.pname,base.oct):clefAt(part,mi)==='bass'?23:31;
    const delta=('cdefgab'.indexOf(letter)-start%7+10)%7-3;
    const pitch=fromDiatonicIndex(start+delta);
    if(ed.armed.chord&&h){ed.addToChord(ed.selection,pitch.pname,pitch.oct,ed.armed.accid);return;}
    ed.armed.rest=false;
    ed.enter(part,mi,vi,h?h.ei+1:voices[vi]?.elements.length||0,makeNote({...ed.armed,...pitch}));
  };
  function sync(){
    ghost();
    sheet.querySelector('.entryCursor')?.remove();
    if(ink.enabled){reset();return;}
    const h=selected();
    const part=h?.part||ed.score.parts.find(p=>p.id===ed.activePartId)||ed.score.parts[0];
    const vi=ed.activeVoice,here=ed.focusBar;
    const held=ed.replacing||ed.armed.chord || (h && h.ei+1<h.voice.elements.length);
    const dest=held?here:findBarWithRoom(ed.score,part,here,vi,elementDuration(makeNote(ed.armed)));
    const mi=dest<0?here:dest;
    const measure=part.measures[mi];
    if(!measure)return;
    const staff=sheet.querySelector('g.staff[data-id^="'+CSS.escape(measure.id)+'-s"]');
    const rect=staff?.querySelector('.staff-hit'),geo=staff&&staffGeometry(staff);
    if(!geo||!rect)return;
    const left=+rect.getAttribute('x'),right=left+(+rect.getAttribute('width')),g=geo.gap;
    let x=left+1.25*g;
    for(const mark of staff.querySelectorAll('g.clef,g.meterSig,g.keySig')){
      const b=mark.getBBox();x=Math.max(x,b.x+b.width+g);
    }
    const anchor=h&&mi===here?h.element:measure.voices[vi]?.elements.at(-1);
    if(anchor){
      const node=staff.querySelector('[data-id="'+CSS.escape(anchor.id)+'"]');
      if(node){const b=node.getBBox();x=ed.replacing||ed.armed.chord?b.x-.45*g:b.x+b.width+.65*g;}
    }
    const cx=Math.min(right-.45*g,Math.max(left+.35*g,x));
    const group=svg(staff,'g',{class:'entryCursor','data-bar':mi+1,'pointer-events':'none'});
    svg(group,'line',{x1:cx,x2:cx,y1:geo.topY-.6*g,y2:geo.bottomY+.6*g,stroke:'#176af2','stroke-width':g*.16});
    svg(group,'circle',{cx,cy:geo.topY-.6*g,r:g*.24,fill:'#176af2'});
    if(ed.replacing)$('selectioninfo').textContent=h?'Replace · keep rhythm':'Choose a note';
    else if(ed.fresh && ed.fresh===ed.selection)$('selectioninfo').textContent=$('selectioninfo').textContent.replace('Editing ','')+' → '+(dest<0?'New bar':'Bar '+(mi+1));
  }
  function preview(staff,x,y){
    ghost();
    if(!staff||ed.drag||ink.enabled||ed.armed.rest)return;
    const info=findMeasure(ed.score,staff.dataset.id.replace(/-s\d+$/,''));
    const geo=staffGeometry(staff),p=toStaffSpace(staff,x,y);
    if(!info||!geo||!p)return;
    const {gap:g,bottomY,halfStep}=geo;
    const base={treble:30,treble8vb:30,bass:18,alto:24,tenor:22,percussion:24}[clefAt(info.part,info.mi)]??30;
    const step=Math.max(14-base,Math.min(49-base,Math.round((bottomY-p.y)/halfStep)));
    const n=fromDiatonicIndex(base+step),cy=bottomY-step*halfStep,cx=p.x;
    const layer=svg(staff,'g',{class:'entryGhost','pointer-events':'none',opacity:'.8'});
    const color='#1466dd';
    for(let i=step<0?-2:10;step<0?i>=step:i<=step;i+=step<0?-2:2){
      const ly=bottomY-i*halfStep;
      svg(layer,'line',{x1:cx-g,x2:cx+g,y1:ly,y2:ly,stroke:color,'stroke-width':g*.09});
    }
    const dur=ed.replacing?selected()?.element.dur:ed.armed.dur;
    svg(layer,'ellipse',{cx,cy,rx:g*.61,ry:g*.42,fill:dur<4?'white':color,stroke:color,'stroke-width':g*.14,transform:'rotate(-18 '+cx+' '+cy+')'});
    const sign=step>=4?-1:1,sx=cx+sign*g*.57;
    if(dur>1)svg(layer,'line',{x1:sx,x2:sx,y1:cy,y2:cy-sign*3*g,stroke:color,'stroke-width':g*.13});
    for(let i=0;i<Math.log2(dur/4);i++){
      const top=cy-sign*(3-i*.48)*g;
      svg(layer,'path',{d:'M'+sx+' '+top+' q '+g+' '+sign*.45*g+' '+.74*g+' '+sign*1.35*g,stroke:color,'stroke-width':g*.16,fill:'none'});
    }
    svg(layer,'text',{x:cx+g*.95,y:cy-.8*g,fill:color,'font-size':g*1.15,'font-family':'sans-serif','font-weight':700}).textContent=n.pname.toUpperCase()+({s:'♯',f:'♭',n:'♮',ss:'𝄪',ff:'𝄫'}[ed.armed.accid]||'')+n.oct;
  }
  let pending=null;
  ed.startEntry=(e,staff)=>{
    if(pending)return;
    pending={id:e.pointerId,staff,startX:e.clientX,startY:e.clientY};
    try{sheet.setPointerCapture(e.pointerId);}catch{}
    preview(staff,e.clientX,e.clientY);
  };
  sheet.addEventListener('pointermove',e=>{
    if(pending && pending.id!==e.pointerId)return;
    if(!pending && (e.buttons||e.pointerType==='touch'||e.target.closest('g.note,g.rest,g.chord,g.clef,g.meterSig,g.keySig')))return ghost();
    preview(pending?.staff||e.target.closest('g.staff'),e.clientX,e.clientY);
  });
  sheet.addEventListener('pointerleave',()=>{if(!pending)ghost();});
  function end(e){
    if(!pending||pending.id!==e.pointerId)return;
    const {staff}=pending;pending=null;ghost();
    const b=staff.querySelector('.staff-hit').getBoundingClientRect();
    if(e.type==='pointerup'&&staff.isConnected&&!ink.enabled&&e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom)
      ed.insertAtPoint(staff,e.clientX,e.clientY);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])sheet.addEventListener(type,end);
  ed.history.onChange((_,why)=>{if(why!=='do'){reset();ed.fresh=null;}});
  return sync;
}
// Plan the whole move before editing. Each note stays intact, including a
// chord's member ids. An overflow can displace more than one later bar.
function insertInside(ed,part,mi,vi,index,note,toast){
  const ops=[],partId=part.id;
  let pending=[note],placed;
  for(let m=mi;pending.length;m++){
    const measure=part.measures[m],voice=measure?.voices[vi];
    const existing=voice?.elements||[],start=m===mi?index:0;
    const list=[...existing.slice(0,start),...pending,...existing.slice(start)];
    const capacity=barCapacity(ed.score,part,m);
    let room=capacity,cut=0;
    while(cut<list.length && room.gte(elementDuration(list[cut]))){
      room=room.sub(elementDuration(list[cut++]));
    }
    if(!cut || cut<start || (cut<list.length && list.some(n=>n.tuplet||n.slur||n.tie||n.beam))){
      toast('Choose a shorter value or insert in an open bar');return null;
    }
    pending=list.slice(cut);
    if(!measure)ops.push({type:'insertMeasure',index:m});
    for(let v=measure?.voices.length??1;v<=vi;v++)ops.push({type:'insertVoice',partId,mi:m,vi:v});
    for(let i=existing.length-1;i>=start;i--)ops.push({type:'removeElement',partId,mi:m,vi,index:i});
    let j=start;
    for(const el of list.slice(start,cut)){
      const op={type:'insertElement',partId,mi:m,vi,index:j,element:el};
      if(el===note)placed=op;
      else {ops.push(op);j++;}
    }
  }
  if(!placed)return null;
  ed.history.transact(()=>{for(const op of ops)ed.history.do(op);ed.history.do(placed);});
  return placed;
}
