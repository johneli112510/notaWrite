// Work in rendered staff spaces so recognition is independent of zoom and DPR.
import {boundsOf,pathLength} from './features.js';
import {staffGeometry} from '../render/engraver.js';
import {newId} from '../model/score.js';

function analyse(stroke,gap) {
  const b=boundsOf([stroke]);
  const l=b.minX/gap,r=b.maxX/gap,t=b.minY/gap,d=b.maxY/gap;
  const w=r-l,h=d-t,x=(l+r)/2,y=(t+d)/2;
  const a=stroke[0],z=stroke.at(-1);
  const straight=pathLength(stroke)<1.23*Math.hypot(a.x-z.x,a.y-z.y);
  return {stroke,l,r,t,d,x,y,w,h,straight,gap,
    stem:straight && h>1.15 && w<.31*h,
    cross:straight && w>.32 && w<1.95 && h<w*.72,
    lineY:px=>(a.y+(z.y-a.y)*(px*gap-a.x)/(z.x-a.x))/gap};
}

// A beam must meet the free ends of at least two stems. Remove it before
// horizontal clustering, otherwise the connected notes look like one symbol.
function findBeams(marks) {
  const beams=[];
  for(const m of marks) {
    if(!m.straight || m.w<1.6 || m.h>m.w*.75) continue;
    for(const edge of ['t','d']) {
      const stems=marks.filter(s=>s.stem && s.h>1.65 && s.x>=m.l-.45 && s.x<=m.r+.45
        && Math.abs(s[edge]-m.lineY(s.x))<.92).sort((a,b)=>a.x-b.x);
      if(stems.length<2 || Math.abs(stems[0].x-m.l)>.85 || Math.abs(stems.at(-1).x-m.r)>.85) continue;
      const same=beams.find(b=>b.stems.length===stems.length && b.stems.every((s,i)=>s===stems[i]));
      if(same) same.lines.push(m);
      else beams.push({stems,lines:[m]});
      break;
    }
  }
  return beams;
}

function accidentals(marks) {
  const used=new Set(), signs=[];
  const take=(pieces,accid)=>{
    pieces.forEach(p=>used.add(p));
    signs.push({pieces,accid,x:Math.max(...pieces.map(p=>p.r)),
      y:(Math.min(...pieces.map(p=>p.t))+Math.max(...pieces.map(p=>p.d)))/2});
  };
  for(const left of marks.filter(m=>m.stem && m.h<3.3)) {
    if(used.has(left))continue;
    const right=marks.find(m=>!used.has(m)&&m.stem && m.h<3.3 && m.x-left.x>.17
      && m.x-left.x<1.1 && Math.abs(m.y-left.y)<1.12);
    if(!right)continue;
    const bars=marks.filter(m=>!used.has(m)&&m.cross && m.l<=left.x+.22 && m.r>=right.x-.22
      && Math.abs(m.x-(left.x+right.x)/2)<.42 && m.y>=Math.max(left.t,right.t)-.35
      && m.y<=Math.min(left.d,right.d)+.35).sort((a,b)=>a.y-b.y);
    if(bars.length!==2 || bars[1].y-bars[0].y<.2) continue;
    const natural=right.t-left.t>.26 && right.d-left.d>.26;
    take([left,right,...bars],natural?'n':'s');
  }
  // A flat has a straight left spine and a small right-facing lower bowl.
  for(const spine of marks) {
    if(used.has(spine)||!spine.stem||spine.h>3.1)continue;
    const bowl=marks.find(m=>!used.has(m)&&!m.straight && m.w>.28 && m.w<1.1
      && m.h>.45 && m.h<1.42 && Math.abs(m.l-spine.x)<.26
      && Math.abs(m.d-spine.d)<.4 && m.t>spine.t+.65
      && [m.stroke[0],m.stroke.at(-1)].every(pt=>Math.abs(pt.x-spine.stroke[0].x)<.36*spine.gap)
      && Math.abs(m.stroke.at(-1).y-m.stroke[0].y)>.55*(boundsOf([m.stroke]).h));
    if(bowl)take([spine,bowl],'f');
  }
  return {used,signs};
}

export function readPhrase(reader,strokes) {
  const fallback=ss=>reader.groupStrokes(ss).map(group=>({group,result:reader.read(group)}));
  const staff=reader.editor.container.querySelector('g.staff');
  const gap=staff && staffGeometry(staff)?.gap*Math.abs(staff.getScreenCTM()?.a);
  if(!gap)return fallback(strokes);
  const marks=strokes.map(s=>analyse(s,gap));
  const beams=findBeams(marks);
  const lines=new Set(beams.flatMap(b=>b.lines));
  const {used,signs}=accidentals(marks.filter(m=>!lines.has(m)));
  const remaining=marks.filter(m=>!lines.has(m)&&!used.has(m));
  // Closely spaced heads may share one cluster. Separate by the stems
  // the beam touches before classifying each column.
  const items=[];
  for(const group of reader.groupStrokes(remaining.map(m=>m.stroke))) {
    const columns=beams.flatMap(b=>b.stems.filter(s=>group.includes(s.stroke)));
    if(columns.length<2) {items.push({group,result:reader.read(group)});continue;}
    const parts=columns.map(s=>[s.stroke]);
    for(const m of remaining.filter(m=>group.includes(m.stroke)&&!columns.includes(m))) {
      let best=Infinity, index=0;
      columns.forEach((s,i)=>{
        const line=beams.find(b=>b.stems.includes(s)).lines[0];
        const up=Math.abs(line.lineY(s.x)-s.t)<1;
        const distance=Math.abs(m.x-s.x+(up ? .5 : -.5));
        if(distance<best){best=distance;index=i;}
      });
      parts[index].push(m.stroke);
    }
    for(const part of parts)items.push({group:part,result:reader.read(part)});
  }
  for(const sign of signs) {
    const group=sign.pieces.map(p=>p.stroke);
    const target=items.find(item=>{
      if(item.result?.kind!=='note')return false;
      const head=marks.find(m=>item.group.includes(m.stroke)&&!m.stem);
      return head && head.x-sign.x>.12 && head.x-sign.x<2.1 && Math.abs(head.y-sign.y)<1.6;
    });
    if(target) {
      target.result.accid=sign.accid;
      target.group.push(...group);
    } else items.push({group,result:reader.read(group,{accid:sign.accid})});
  }
  for(const {stems,lines} of beams) {
    const members=stems.map(s=>items.find(item=>item.group.includes(s.stroke)));
    const first=members[0]?.result;
    if(lines.length>2 || new Set(members).size!==members.length || !first ||
      members.some((item,i)=>!['note','chord'].includes(item?.result?.kind) ||
        item.result.part!==first.part || item.result.mi!==first.mi || item.result.beam ||
        items.indexOf(item)!==items.indexOf(members[0])+i)) {
      return [{group:strokes,result:{kind:'miss',reason:'Redraw the beam within one bar'}}];
    }
    const beam=newId('bm');
    for(const item of members) Object.assign(item.result,{beam,dur:lines.length===1?8:16,corrected:false});
    members[0].group.push(...lines.map(m=>m.stroke));
  }
  return items;
}

// Short diagonal heads and detached stems. In phrase mode the writer can
// return for accidentals and a slur after completing both beam groups.
export function readSketch(reader, strokes) {
  const staff=reader.editor.container.querySelector('g.staff');
  const gap=staff && staffGeometry(staff)?.gap*Math.abs(staff.getScreenCTM()?.a);
  if(!gap)return [];
  const marks=strokes.map(s=>analyse(s,gap));
  const fail=reason=>[{group:strokes,result:{kind:'miss',reason}}];
  const arcs=marks.filter(m=>{
    if(m.w<2.5 || m.stroke.length<4)return false;
    const a=m.stroke[0],b=m.stroke.at(-1);
    if(Math.abs(a.x-b.x)<.9*m.w*gap)return false;
    const mid=m.stroke.filter(p=>Math.abs(p.x/gap-m.x)<m.w*.22);
    const lift=mid.map(p=>m.lineY(p.x/gap)-p.y/gap).sort((a,b)=>a-b);
    return lift.length && lift[Math.floor(lift.length/2)]>.55;
  });
  if(arcs.length>1)return fail('Use one slur per phrase');
  const bare=marks.filter(m=>!arcs.includes(m));
  const {used,signs}=accidentals(bare);
  const free=bare.filter(m=>!used.has(m));
  const slash=m=>m.w>.12 && m.w<1.45 && m.h>.19 && m.h<1.48 &&
    m.h/m.w>.32 && m.h/m.w<4.6 &&
    Math.abs(m.stroke.at(-1).y-m.stroke[0].y)>.55*m.h*gap &&
    pathLength(m.stroke)<1.5*gap*Math.hypot(m.w,m.h);
  const oval=m=>m.w>.42 && m.w<2 && m.h>.32 && m.h<1.6 &&
    pathLength(m.stroke)>.98*gap*(m.w+m.h) && !slash(m);
  const heads=free.filter(m=>slash(m)||oval(m)).sort((a,b)=>a.x-b.x);
  if(!heads.some(slash) && !arcs.length)return readPhrase(reader,strokes);
  if(!heads.length)return fail('Draw the noteheads first');
  // Use the actual ends of tilted stems, not their horizontal midpoint.
  const stems=free.filter(m=>m.straight && m.h>1.48 && m.w<m.h*.55);
  const lines=free.filter(m=>!heads.includes(m)&&!stems.includes(m));
  const items=[];
  for(const h of heads) {
    const near=stems.flatMap(s=>{
      const ends=[s.stroke[0],s.stroke.at(-1)];
      return ends.map((p,i)=>{
        const dx=Math.abs(p.x/gap-h.x),dy=Math.abs(p.y/gap-h.y);
        return {s,tip:ends[1-i],dx,dy,cost:dx*dx+.7*dy*dy};
      });
    }).filter(e=>e.dx<1.18 && e.dy<1.58).sort((a,b)=>a.cost-b.cost);
    if(!near.length)return fail('Check the stem at note '+(items.length+1));
    const {s,tip}=near[0];
    stems.splice(stems.indexOf(s),1);
    const match=reader.read([h.stroke,s.stroke],{personalOnly:true});
    const result=match?.personal ? match : reader.read([h.stroke],{fallback:true});
    if(!result.dur)return fail('Keep noteheads on one staff');
    if(!result.personal && oval(h) && pathLength(h.stroke)<2.07*gap*(h.w+h.h))result.dur=2;
    items.push({h,s,tip:tip.y/gap,tipX:tip.x/gap,group:[h.stroke,s.stroke],result});
  }
  const first=items[0].result;
  if(stems.length || items.some(({result:r})=>r.part!==first.part || r.mi!==first.mi || r.index!==first.index))
    return fail('Use one open space in a single bar and check stray stems');
  for(const sign of signs){
    const target=items.find(({h})=>h.x>sign.x && h.x-sign.x<2.35 && Math.abs(h.y-sign.y)<1.45);
    if(!target || target.result.accid)return fail('Place the accidental just before its note');
    target.result.accid=sign.accid;
    target.group.push(...sign.pieces.map(p=>p.stroke));
  }
  for(const line of lines){
    if(!line.straight || line.w<1.35 || line.h>line.w*.6)return fail('Check the beam or accidental');
    const closest=x=>items.reduce((a,b)=>Math.abs(a.tipX-x)<=Math.abs(b.tipX-x)?a:b);
    const left=items.indexOf(closest(line.l)),right=items.indexOf(closest(line.r));
    const members=items.slice(left,right+1);
    if(members.length<2 || Math.abs(members[0].tipX-line.l)>1.2 ||
      Math.abs(members.at(-1).tipX-line.r)>1.2 ||
      members.some(({tipX,tip})=>Math.abs(tip-line.lineY(tipX))>1.35))
      return fail('Join the free stem ends with the beam');
    const prior=members[0].result.beam;
    if(members.some(i=>i.result.beam!==prior || i.result.dur===16) ||
       (prior && items.filter(i=>i.result.beam===prior).length!==members.length))
      return fail('Check overlapping beams');
    const beam=prior||newId('bm');
    members.forEach(i=>Object.assign(i.result,{beam,dur:prior?16:8}));
    members[0].group.push(line.stroke);
  }
  if(arcs.length){
    const arc=arcs[0],last=items.at(-1);
    if(items.length<2 || Math.abs(arc.l-items[0].h.x)>2 || Math.abs(arc.r-last.h.x)>2 ||
       arc.t>=Math.min(...heads.map(h=>h.y)))return fail('Arch the slur over the first and last notes');
    first.phraseSlur=true;
    items[0].group.push(arc.stroke);
  }
  first.sketch=true;
  return items;
}
