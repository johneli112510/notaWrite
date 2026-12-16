// A direct HTML audio path for devices where the Web Audio output is silent.
// Render synchronously so play() still runs inside the activating tap.
export function pianoWave(events, volume, rangeSeconds=null) {
  const rate = 22050;
  const seconds = rangeSeconds ?? events.reduce((end,e) => Math.max(end,e.at+e.length),0) + .32;
  if (seconds > 301) throw new Error('Use Live instruments for scores over five minutes.');
  const samples = new Float32Array(Math.ceil(seconds*rate));
  for (const {midi,at,length,level=1} of events) {
    const step = 2*Math.PI*440*2**((midi-69)/12)/rate;
    const start = Math.round(at*rate);
    const size = Math.floor((length+.3)*rate);
    for (let i=0; i<size && start+i<samples.length; i++) {
      const t=i/rate, p=i*step;
      const envelope = Math.min(1,t*180)*(.36+.64*Math.exp(-4*t))*Math.exp(-19*Math.max(0,t-length));
      samples[start+i] += level*envelope*(Math.sin(p)+.24*Math.sin(2*p)+.09*Math.sin(3*p));
    }
  }
  // Fade the last few milliseconds to avoid a click at the loop boundary.
  if(rangeSeconds!=null) {
    for(let i=0;i<Math.min(160,samples.length);i++) samples[samples.length-1-i]*=i/160;
  }
  const bytes = new ArrayBuffer(44+samples.length*2), view = new DataView(bytes);
  const tag = (i,str) => [...str].forEach((ch,k)=>view.setUint8(i+k,ch.charCodeAt(0)));
  const u32 = (i,n)=>view.setUint32(i,n,true), u16 = (i,n)=>view.setUint16(i,n,true);
  tag(0,'RIFF'); u32(4,bytes.byteLength-8); tag(8,'WAVEfmt '); u32(16,16);
  u16(20,1); u16(22,1); u32(24,rate); u32(28,rate*2); u16(32,2); u16(34,16);
  tag(36,'data'); u32(40,samples.length*2);
  for(let i=0;i<samples.length;i++) view.setInt16(44+2*i,31000*volume*Math.tanh(.45*samples[i]),true);
  return new Blob([bytes],{type:'audio/wav'});
}
