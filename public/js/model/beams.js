// A beam ends at any break in membership, duration, bar, or voice.
// Ignore stale singletons after edits or deletions.
export function beamEdges(list,i) {
  const el=list[i];
  if(!el?.beam || el.kind==='rest' || el.tuplet || el.grace || ![8,16].includes(el.dur))return '';
  const joins=n=>n && n.beam===el.beam && n.dur===el.dur && n.kind!=='rest' && !n.tuplet && !n.grace;
  const left=joins(list[i-1]),right=joins(list[i+1]);
  return left ? (right?'continue':'end') : right?'begin':'';
}
