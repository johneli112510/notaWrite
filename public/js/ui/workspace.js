import {newId,findElement, makeNote, keySignatureAlteration, keySigAt, meterAt, voiceDuration, elementDuration, findBarWithRoom} from '../model/score.js';

const $ = id => document.getElementById(id);
const names = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const pitch = n => n.pname.toUpperCase()+({f:'♭',s:'♯',n:'♮',ff:'♭♭',ss:'♯♯'}[n.accid]||'')+n.oct;

export function setupWorkspace(editor, playback, ink, toast, togglePlay) {
  const active = () => editor.score.parts.find(p=>p.id===editor.activePartId) || editor.score.parts[0];
  const hit = () => editor.selection && findElement(editor.score,editor.selection);
  const box = $('pianobox');
  let octave = 3, writing = false, insertAfter = null;
  editor.history.onChange(()=>{insertAfter=null;});
  const canReposition = () => {
    if (!ink.current && !ink.strokes.length) return true;
    toast('Convert or clear your Pencil strokes first');
    return false;
  };
  function staff() {
    const id = active().measures[editor.focusBar]?.id;
    return editor.container.querySelector('g.staff[data-id^="'+CSS.escape(id)+'-s"]');
  }
  function reveal() {
    const target = staff();
    if (!target) return;
    target.scrollIntoView({block:'nearest',inline:'nearest'});
    const rect = target.querySelector('.staff-hit');
    rect?.animate?.([{fill:'rgba(13,158,139,.21)'},{fill:'transparent'}],{duration:1200});
  }
  function jump(index,part=active()) {
    if (!canReposition()) return;
    insertAfter=null;
    editor.activePartId=part.id;
    editor.focusedBar=Math.max(0,Math.min(part.measures.length-1,index));
    editor.armed.chord=false;
    editor.select(null);
    reveal();
  }
  $('location').onclick=()=>{
    if (!canReposition()) return;
    $('jumpstaff').replaceChildren(...editor.score.parts.map((p,i)=>new Option(
      (p.name||'Staff '+(i+1))+' · '+p.clef,p.id)));
    $('jumpstaff').value=active().id;
    $('jumpbar').max=active().measures.length;
    $('jumpbar').value=editor.focusBar+1;
    $('navigate').showModal();
    $('jumpbar').focus();
    $('jumpbar').select();
  };
  $('jumpto').onsubmit=e=>{
    e.preventDefault();
    $('navigate').close();
    jump(Number($('jumpbar').value)-1,editor.score.parts.find(p=>p.id===$('jumpstaff').value));
  };
  $('beamtool').onclick=()=>{
    if(!canReposition()) return;
    const selected=hit();
    if(!selected)return toast('Select the first eighth or sixteenth note.');
    const {element,voice,ei}=selected;
    const eligible=n=>n && n.kind!=='rest' && !n.tuplet && !n.grace &&
      n.dur===element.dur && [8,16].includes(n.dur);
    const options=$('beamoptions');
    options.replaceChildren();
    function apply(notes,beam) {
      editor.history.transact(()=>{
        for(const n of notes)editor.history.do({type:'patchElement',elementId:n.id,patch:{beam}});
      });
      $('beamdialog').close();
      editor.render();
    }
    const run=[];
    for(const n of voice.elements.slice(ei,ei+8)){
      if(!eligible(n))break;
      run.push(n);
      if(run.length<2)continue;
      const button=document.createElement('button');
      const notes=run.slice();
      button.className='btn';
      button.textContent=notes.length+' notes';
      button.onclick=()=>apply(notes,newId('bm'));
      options.append(button);
    }
    if(!options.childElementCount && !element.beam)
      return toast('Select the first of two or more matching eighths or sixteenths.');
    $('unbeam').disabled=!element.beam;
    $('unbeam').onclick=()=>apply(voice.elements.filter(n=>n.beam===element.beam),null);
    $('beamdialog').showModal();
  };
  $('nextnote').onclick=()=>{
    if(!canReposition()) return;
    insertAfter=editor.selection;
    editor.focusedBar=editor.focusBar;
    editor.armed.chord=false;
    editor.armed.accid=null;
    editor.armed.rest=false;
    editor.select(null);
    window.showTab('notes');
  };
  $('playhere').onclick=()=>{
    if (!canReposition()) return;
    if(playback.playing) { playback.stop(); playback.onEnd?.(); }
    const id=editor.score.parts[0].measures[editor.focusBar].id;
    const entry=editor.engraver.timemap.find(t=>t.measureOn===id);
    if (!entry) return toast('Select another measure or use Play from the beginning.');
    togglePlay(entry.tstamp);
  };
  function resize(percent) {
    if (!canReposition()) return;
    editor.zoom=Math.max(80,Math.min(160,percent))/100;
    editor.render();
    reveal();
    try {localStorage.setItem('notawrite.zoom',String(editor.zoom));} catch {}
  }
  $('sizeDown').onclick=()=>resize(Math.round((editor.zoom||1)*100)-20);
  $('sizeUp').onclick=()=>resize(Math.round((editor.zoom||1)*100)+20);
  $('sizeReset').onclick=()=>resize(100);
  try {
    const saved=Number(localStorage.getItem('notawrite.zoom'));
    if (saved>=.8 && saved<=1.6) {editor.zoom=saved;editor.render();}
  } catch {}

  function mode(on) {
    writing=on;
    $('listen').setAttribute('aria-pressed',String(!on));
    $('write').setAttribute('aria-pressed',String(on));
    $('keyhint').textContent=on?'Keys add notes to the active staff':'Try notes without changing your score';
    if(on) { editor.setRestMode(false); window.showTab('notes'); }
  }
  function closeKeys() {
    box.hidden=true;
    $('pianobutton').setAttribute('aria-expanded','false');
    mode(false);
  }
  $('listen').onclick=()=>mode(false);
  $('write').onclick=()=>mode(true);
  $('closekeys').onclick=closeKeys;
  $('pencil').addEventListener('click',closeKeys);
  $('tapmode').addEventListener('click',closeKeys);
  $('pianobutton').onclick=()=>{
    if(!box.hidden) return closeKeys();
    if(!canReposition()) return;
    if(ink.enabled) $('pencil').click();
    box.hidden=false;
    $('pianobutton').setAttribute('aria-expanded','true');
    mode(false);
    reveal();
  };

  function press(midi) {
    if(playback.playing) { playback.stop(); playback.onEnd?.(); }
    if(!writing) {
      if (!playback.volume) return toast('Raise the volume in Sound');
      playback.preview([{midi,at:0,length:.55,sound:'piano'}]).catch(err=>{
        if(err.name!=='AbortError') toast('Check Sound → Test sound');
      });
      return;
    }
    if (editor.armed.rest) return toast('Turn off Rest to enter a pitch');
    const part=active(), mi=editor.focusBar, vi=editor.activeVoice;
    const voices=part.measures[mi].voices;
    if(vi>voices.length) return toast('Choose the previous voice first');
    const {dur,dots,chord}=editor.armed;
    const label=names[midi%12], oct=Math.floor(midi/12)-1;
    const selected=hit();
    const anchor=selected || (insertAfter && findElement(editor.score,insertAfter));
    const index=anchor && anchor.part===part && anchor.mi===mi && anchor.vi===vi
      ? anchor.ei+1 : (voices[vi]?.elements.length||0);
    const note=makeNote({pname:label[0].toLowerCase(),oct,dur,dots});
    const dest=chord?mi:findBarWithRoom(editor.score,part,mi,vi,elementDuration(note));
    const key=keySigAt(editor.score,part,dest<0?part.measures.length-1:dest);
    const alter=label.length>1?1:0;
    note.accid=keySignatureAlteration(note.pname,key)===alter?null:alter?'s':'n';
    if(chord) {
      if(!selected || selected.element.kind==='rest') return toast('Select a note before adding chord tones');
      editor.addToChord(editor.selection,note.pname,oct,note.accid);
      return;
    }
    const placed=editor.placeElement(part,mi,vi,index,note);
    if(!placed) return toast('Choose a shorter duration');
    editor.armed.rest=false;
    editor.focusedBar=placed.mi;
    editor.selection=note.id;
    editor.render();
    reveal();
  }
  function keys() {
    const host=$('ivories');
    host.replaceChildren();
    const start=(octave+1)*12;
    let white=0;
    for(let i=0;i<=24;i++){
      const midi=start+i, name=names[midi%12], black=name.length>1;
      const key=document.createElement('button');
      key.className=black?'black':'white';
      key.textContent=name+(name==='C'?Math.floor(midi/12)-1:'');
      key.setAttribute('aria-label','Piano '+name+(Math.floor(midi/12)-1));
      if(black) key.style.left=(white*100/15)+'%';
      else white++;
      key.onpointerdown=e=>{
        if(e.button!==0)return;
        e.preventDefault();
        key.classList.add('pressed');
        key.setPointerCapture(e.pointerId);
        press(midi);
      };
      key.onlostpointercapture=key.onpointercancel=key.onpointerup=()=>key.classList.remove('pressed');
      key.onclick=e=>{if(e.detail===0)press(midi);};
      host.append(key);
    }
    $('octaves').textContent='C'+octave+' – C'+(octave+2);
    $('lower').disabled=octave<=2;
    $('higher').disabled=octave>=5;
  }
  $('lower').onclick=()=>{octave--;keys();};
  $('higher').onclick=()=>{octave++;keys();};
  keys();
  const labels={chord:'Chord',rest:'Rest',dot:'Dot',slur:'Slur',tie:'Tie',tuplet:'Triplet',grace:'Grace'};
  for(const [attr,text] of Object.entries(labels)){
    const el=document.querySelector('[data-'+attr+']');
    const span=document.createElement('span');
    span.textContent=text;
    span.className='caption';
    el.append(span);
  }
  function sync() {
    if(editor.selection) insertAfter=null;
    const selected=hit()?.element, part=active(), mi=editor.focusBar;
    const measure=part.measures[mi];
    if(!measure) return;
    const voice=measure.voices[editor.activeVoice];
    const {count,unit}=meterAt(editor.score,part,mi);
    const filled=voice?voiceDuration(voice).toFloat()*unit:0;
    const name=selected ? selected.kind==='rest'?'Rest':selected.kind==='chord'?selected.notes.map(pitch).join(' '):pitch(selected) : '';
    $('selectioninfo').textContent=selected?'Editing '+name:(part.name||part.clef[0].toUpperCase()+part.clef.slice(1))+' · '+(editor.armed.rest?'Rest':'Next note');
    $('nextnote').hidden=!selected;
    $('beatcount').textContent=+filled.toFixed(2)+' / '+count+' beats';
    $('beatline').style.width=Math.min(100,filled/count*100)+'%';
    $('beatline').style.background=filled>count?'#b54327':'';
    $('playhere').textContent='▶ From bar '+(mi+1);
    const size=Math.round((editor.zoom||1)*100);
    $('sizeReset').textContent=size+'%';
    $('sizeDown').disabled=size<=80;
    $('sizeUp').disabled=size>=160;
  }
  return {sync,jump,closeKeys};
}
