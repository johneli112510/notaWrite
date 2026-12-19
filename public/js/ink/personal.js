import {boundsOf,pathLength} from './features.js';

const key='notawrite.personal.1', names={1:'Whole',2:'Half',4:'Quarter',8:'Eighth'};
let examples=[];
try {
  const stored=JSON.parse(localStorage.getItem(key)||'[]');
  if(Array.isArray(stored))examples=stored.filter(e=>names[e.dur] && [e.w,e.h,e.anchor].every(Number.isFinite)
    && Array.isArray(e.lines) && e.lines.length>0 && e.lines.length<=5 &&
    e.lines.every(l=>Array.isArray(l)&&l.length===48&&l.every(Number.isFinite))).slice(-20);
} catch {}

// Sample at equal distances along the pen path, independent of device rate.
function shape(strokes,gap) {
  if(!strokes.length || strokes.length>5 || !gap)return null;
  const b=boundsOf(strokes),w=b.w/gap,h=b.h/gap;
  if(w<.16 || h<.16 || w>3.5 || h>7 || strokes.some(s=>pathLength(s)<.09*gap))return null;
  const lines=strokes.map(points=>{
    const step=pathLength(points)/23, out=[];
    let j=1,offset=0;
    for(let i=0;i<24;i++){
      let a,z,len;
      while(true){
        a=points[j-1];z=points[j];len=Math.hypot(z.x-a.x,z.y-a.y);
        if(offset+len>=i*step || j===points.length-1)break;
        offset+=len;j++;
      }
      const t=Math.min(1,(i*step-offset)/(len||1));
      out.push((a.x+(z.x-a.x)*t-b.minX)/b.w,(a.y+(z.y-a.y)*t-b.minY)/b.h);
    }
    return out;
  });
  return {w,h,lines};
}
function distance(a,b){
  if(a.lines.length!==b.lines.length)return Infinity;
  const dw=Math.abs(Math.log(a.w/b.w)),dh=Math.abs(Math.log(a.h/b.h));
  if(dw>.77||dh>.57)return Infinity;
  const pool=b.lines.slice();
  let total=0;
  for(const line of a.lines){
    let best=Infinity,pick=0;
    pool.forEach((other,index)=>{
      let forward=0,reverse=0;
      for(let i=0;i<48;i++){
        forward+=(line[i]-other[i])**2;
        reverse+=(line[i]-other[46-i+2*(i%2)])**2;
      }
      const err=Math.sqrt(Math.min(forward,reverse)/24);
      if(err<best){best=err;pick=index;}
    });
    pool.splice(pick,1);total+=best;
  }
  return total/a.lines.length+.09*dw+.12*dh;
}
function nearest(sample){
  if(!sample)return null;
  const ranked=examples.map(e=>({e,d:distance(sample,e)})).sort((a,b)=>a.d-b.d);
  const best=ranked[0];
  if(!best || best.d>.19 || ranked.some(r=>r.e.dur!==best.e.dur && r.d<best.d+.045))return null;
  return best.e;
}
export function personalMatch(strokes,gap){
  if(!examples.length)return null;
  const e=nearest(shape(strokes,gap));
  if(!e)return null;
  const b=boundsOf(strokes);
  return {dur:e.dur,y:b.minY+b.h*e.anchor};
}

export function setupPersonal(ink){
  const $=id=>document.getElementById(id);
  const dialog=$('personal'),canvas=$('practiceInk'),ctx=canvas.getContext('2d');
  const message=$('sampleMessage'),duration=$('sampleDur');
  const gap=30, middle=155;
  let strokes=[],active=null;
  function paint(){
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,560,310);
    ctx.fillStyle='#e1f6f0';ctx.fillRect(0,middle-9,560,18);
    for(let i=-2;i<=2;i++){
      ctx.fillStyle=i?'#788996':'#087969';ctx.fillRect(15,middle+i*gap,530,i?1:2);
    }
    ctx.lineCap=ctx.lineJoin='round';ctx.strokeStyle='#165ac1';ctx.lineWidth=3;
    for(const line of strokes){
      ctx.beginPath();for(const p of line)ctx.lineTo(p.x,p.y);ctx.stroke();
    }
  }
  function update(){
    $('calibrate').textContent=examples.length?'My Pencil · '+examples.length:'Calibrate';
    $('profileCount').textContent=[4,2,1,8].map(d=>names[d]+' '+examples.filter(e=>e.dur===d).length+'/5').join('   ·   ');
    $('resetProfile').disabled=!examples.length;
    $('learnInk').disabled=!strokes.length||!!active;
    $('retryInk').disabled=!strokes.length;
  }
  function clear(text='Draw one note with its head centered on the green line.'){
    active=null;strokes=[];paint();update();message.textContent=text;
  }
  function store(next){
    try{localStorage.setItem(key,JSON.stringify(next));examples=next;return true;}
    catch{message.textContent='Storage unavailable. Your changes were not saved.';return false;}
  }
  $('calibrate').onclick=()=>{
    if(ink.current)return;
    clearTimeout(ink.timer);dialog.showModal();clear();
  };
  $('profileDone').onclick=()=>dialog.close();
  dialog.onclose=()=>{clear();if(ink.strokes.length)ink.preview();};
  duration.onchange=()=>clear();
  $('retryInk').onclick=()=>clear();
  $('resetProfile').onclick=()=>{
    if(confirm('Remove all personal note examples on this device?')&&store([]))clear('Personal examples removed.');
  };
  function add(e){
    const b=canvas.getBoundingClientRect(),line=strokes.at(-1);
    const x=(e.clientX-b.left)*560/b.width,y=(e.clientY-b.top)*310/b.height;
    if(!line.length||Math.hypot(line.at(-1).x-x,line.at(-1).y-y)>.6)line.push({x,y});
  }
  canvas.onpointerdown=e=>{
    if(active!==null||e.pointerType==='touch')return;
    e.preventDefault();active=e.pointerId;
    try{canvas.setPointerCapture(active);}catch{}
    strokes.push([]);add(e);update();
  };
  canvas.onpointermove=e=>{if(active===e.pointerId){add(e);paint();}};
  canvas.onpointercancel=e=>{if(active===e.pointerId){active=null;strokes.pop();paint();update();}};
  canvas.onpointerup=e=>{
    if(active!==e.pointerId)return;
    add(e);active=null;paint();
    const matched=nearest(shape(strokes,gap));
    message.textContent=matched?'Personal match · '+names[matched.dur]:'Finish the note, then save this example.';
    update();
  };
  $('learnInk').onclick=()=>{
    const sample=shape(strokes,gap),b=boundsOf(strokes),dur=+duration.value;
    if(!sample || (dur!==1 && sample.h<1.5) || (dur===1 && sample.h>2) ||
       !strokes.some(s=>s.some(p=>Math.abs(p.y-middle)<gap*.7)) ||
       (dur!==1 && Math.min(Math.abs(middle-b.minY),Math.abs(middle-b.maxY))>gap*1.1)){
      message.textContent='Try again. Center the head on green and include the stem except for whole notes.';return;
    }
    const conflict=examples.find(e=>e.dur!==dur&&distance(sample,e)<.07);
    if(conflict){message.textContent='Too similar to your '+names[conflict.dur].toLowerCase()+' note. Make the difference clearer.';return;}
    const next=examples.slice();
    if(next.filter(e=>e.dur===dur).length>=5)next.splice(next.findIndex(e=>e.dur===dur),1);
    next.push({...sample,dur,anchor:Math.max(0,Math.min(1,(middle-b.minY)/b.h))});
    if(store(next))clear(names[dur]+' saved. Draw it again to test the match, or choose another note.');
  };
  update();
}
