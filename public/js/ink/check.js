import {meterAt,barCapacity,roomInBar,elementDuration,tempoAt,keySigAt,midiOf} from '../model/score.js';
import {soundingShift} from '../audio/playback.js';
const names={1:'whole',2:'half',4:'quarter',8:'eighth',16:'16th',32:'32nd',64:'64th'};
const values=[1,2,4,8,16,32,64].flatMap(dur=>[0,1].map(dots=>({dur,dots})));
export const valueName=v=>(v.dots?'dotted ':'')+names[v.dur];
const beats=(v,unit)=>Number((v.toFloat()*unit).toFixed(4));

// Measure each voice separately, counting a chord as one rhythmic event.
export function checkBars(score,items){
  const groups=new Map();
  items.forEach(({result:r},i)=>{
    if(!r?.dur||!r.part)return;
    const {part,mi,vi}=r,key=[part.id,mi,vi].join('/');
    if(!groups.has(key)){
      const {count,unit}=meterAt(score,part,mi);
      const room=roomInBar(score,part,mi,vi);
      groups.set(key,{mi,vi,part,room,count,unit,left:room,indices:[]});
    }
    const row=groups.get(key);
    row.indices.push(i);
    row.left=row.left.sub(elementDuration(r));
  });
  return [...groups.values()].map(row=>{
    const {left,room,count,unit,indices,mi,vi,part}=row;
    const used=barCapacity(score,part,mi).sub(left);
    row.ratio=used.toFloat()*unit/count;
    row.over=left.num<0;
    row.label=(part.name||'Staff')+' · Bar '+(mi+1)+' · V'+(vi+1);
    row.summary=beats(used,unit)+' / '+count+' beats · '+(left.num===0?'Full bar':
      Math.abs(beats(left,unit))+(row.over?' over':' left'));
    row.suggestions=[];
    if(!row.over||!room.num)return row;
    // Prefer a change to the last note, then try an equal division.
    const last=indices.at(-1),end=items[last].result;
    const exact=values.find(v=>elementDuration(v).eq(left.add(elementDuration(end))));
    if(exact&&!end.beam)row.suggestions.push({indices:[last],value:exact,label:'Note '+(last+1)+' → '+valueName(exact)});
    const even=values.find(v=>indices.reduce(rem=>rem.sub(elementDuration(v)),room).isZero());
    if(even&&indices.length>1&&indices.every(i=>!items[i].result.beam||[8,16].includes(even.dur)))
      row.suggestions.push({indices,value:even,label:'All '+indices.length+' → '+valueName(even)});
    return row;
  });
}

export function previewNotes(score,items){
  const notes=[];
  let at=0,barStart=0,previous=null;
  for(const {result:r} of items){
    const {part,mi}=r;
    if(r.continuous && previous!==null && mi!==previous){
      for(let i=previous;i<mi;i++)barStart+=barCapacity(score,part,i).toFloat()*240/tempoAt(score,part,i);
      at=Math.max(at,barStart);
    }
    previous=mi;
    const span=elementDuration(r).toFloat()*240/tempoAt(score,part,mi);
    if(r.kind!=='rest')for(const n of r.notes||[r]){
      const midi=midiOf(n,keySigAt(score,part,mi))+soundingShift(part,mi);
      notes.push({midi,at,length:Math.max(.04,span*.87),sound:part.sound||'piano'});
    }
    at+=span;
  }
  return {notes,seconds:at};
}
