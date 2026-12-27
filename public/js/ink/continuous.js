import {boundsOf} from './features.js';
import {readSketch} from './phrase.js';
import {makeNote,makeChord,makeRest,findMeasure} from '../model/score.js';
import {checkBars} from './check.js';

// Use the fixed staff hit rectangles. Group bounds also include stems, lyrics
// and ledger lines and therefore change as music is added.
export function readContinuous(reader,strokes){
  const {editor}=reader;
  const staffs=[];
  for(const node of editor.container.querySelectorAll('g.staff')){
    const rect=node.querySelector('.staff-hit')?.getBoundingClientRect();
    if(!rect?.width||!rect.height)continue;
    staffs.push({node,rect,mid:(rect.top+rect.bottom)/2,gap:rect.height/11});
  }
  const bars=new Map();
  const fail=(reason,group)=>({group,result:{kind:'miss',reason}});
  for(const line of strokes){
    const b=boundsOf([line]),x=(b.minX+b.maxX)/2,y=(b.minY+b.maxY)/2;
    let staff=null,dist=Infinity;
    for(const s of staffs){
      if(x<s.rect.left||x>s.rect.right)continue;
      const dy=Math.abs(y-s.mid);
      if(dy<dist && dy<6*s.gap){staff=s;dist=dy;}
    }
    if(!staff)return [fail('Stroke outside staff · undo the last stray stroke',[line])];
    const {node,rect,gap}=staff;
    if(b.minX<rect.left-gap*.6||b.maxX>rect.right+gap*.6)
      return [fail('Keep each beam and slur inside one bar',[line])];
    if(!bars.has(node)){
      const hit=findMeasure(editor.score,node.dataset.id.replace(/-s\d+$/,''));
      if(!hit)return [fail('Staff changed · redraw',[line])];
      bars.set(node,{...hit,node,lines:[]});
    }
    bars.get(node).lines.push(line);
  }
  const sorted=[...bars.values()].sort((a,b)=>a.mi-b.mi);
  if(sorted.some(b=>b.part!==sorted[0].part))return [fail('Use one staff at a time',strokes)];
  const items=[];
  for(const {mi,node,lines} of sorted){
    const local=Object.create(reader);
    local.fixedStaff=node;
    const group=readSketch(local,lines);
    const bad=group.find(i=>!i.result?.dur);
    if(!group.length||bad){
      items.push(fail('Bar '+(mi+1)+' · '+(bad?.result?.reason||'Finish the note or undo the last stroke'),lines));
      continue;
    }
    for(const item of group){
      item.result.continuous=true;
      item.barLines=lines;
      items.push(item);
    }
  }
  return items;
}

export function progress(score,items){
  const bad=items.find(i=>!i.result?.dur);
  if(bad)return {text:bad.result.reason,ready:false};
  const rows=checkBars(score,items);
  const text=rows.map(r=>'Bar '+(r.mi+1)+' · '+r.summary).join('   /   ');
  return {text,ready:rows.length>0&&rows.every(r=>!r.over)};
}

export function commitContinuous(ink,items){
  const editor=ink.editor,ops=[],byBar=new Map();
  let last;
  for(const {result:r} of items){
    if(!byBar.has(r.mi))byBar.set(r.mi,[]);
    byBar.get(r.mi).push(r);
  }
  for(const [mi,group] of byBar){
    const {part,vi}=group[0],measure=part.measures[mi];
    if(!measure||vi>measure.voices.length||group.some(r=>r.part!==part||r.vi!==vi)){
      ink.onResult({message:'Check staff and voice in bar '+(mi+1)});return;
    }
    const voice=measure.voices[vi],partId=part.id;
    if(!voice)ops.push({type:'insertVoice',partId,mi,vi});
    const placed=group.map(r=>{
      const element=r.kind==='rest'?makeRest(r):r.kind==='chord'?makeChord(r):makeNote(r);
      if(r.beam)element.beam=r.beam;
      return {r,element};
    });
    if(group[0].phraseSlur && placed.length>1){
      placed[0].element.slur=true;
      placed[0].element.slurEnd=placed.at(-1).element.id;
    }
    placed.sort((a,b)=>a.r.index-b.r.index);
    for(const [offset,{r,element}] of placed.entries()){
      if(!Number.isInteger(r.index)||r.index<0||r.index>(voice?.elements.length||0)){
        ink.onResult({message:'Check insertion position in bar '+(mi+1)});return;
      }
      ops.push({type:'insertElement',partId,mi,vi,index:r.index+offset,element});
      last=element.id;
    }
  }
  if(!last)return;
  ink.discard();
  editor.history.transact(()=>ops.forEach(op=>editor.history.do(op)));
  editor.select(last);
  editor.render();
  ink.onResult({message:items.length+' symbols in '+byBar.size+(byBar.size===1?' bar':' bars')+' · Undo together'});
}
