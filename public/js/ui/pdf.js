import {musicXmlToScore} from '../render/musicxml.js';
import {scoreToMei} from '../render/mei.js';
import {Engraver} from '../render/engraver.js';
import {iterElements, measureFill} from '../model/score.js';

const $=id=>document.getElementById(id);
const limit=12000000;

async function inspect(xml,fileName) {
  const score=musicXmlToScore(xml);
  let pitches=0, over=0;
  for(const {element:e} of iterElements(score)) {
    if(e.kind==='note') pitches++;
    else if(e.kind==='chord') pitches+=e.notes.length;
  }
  if(!pitches)throw new Error('No pitched notes were found. Try a clearer scan.');
  for(const part of score.parts)for(let i=0;i<part.measures.length;i++)
    if(measureFill(score,part,i).state==='over')over++;
  if(!score.title || score.title==='Imported score')score.title=fileName.replace(/\.pdf$/i,'')||'Imported score';
  // Use a separate renderer so rejecting a result never alters the live score.
  const renderer=new Engraver();
  let svg;
  try {
    await renderer.init();
    renderer.setLayout({width:800,scale:60,staves:score.parts.length});
    renderer.load(scoreToMei(score));
    renderer.buildTimemap();
    if(!renderer.timemap.some(frame=>frame.on?.length))throw new Error('No playable notes');
    const sample={...score,parts:score.parts.map(p=>({...p,measures:p.measures.slice(0,4)}))};
    renderer.load(scoreToMei(sample));
    svg=renderer.renderPage(1);
    if(!svg.includes('<svg'))throw new Error('No preview');
  } catch {
    throw new Error('The recognized score could not be engraved. Try fewer pages or another scan.');
  } finally { renderer.toolkit?.destroy(); }
  return {score,svg,pitches,over};
}

export function setupPDF({ink,toast,api,switchScore,download,safeName,stop}) {
  const dialog=$('pdfdialog'),error=dialog.querySelector('.problem'),status=$('pdfstate');
  const input=$('pdfinput'),key=$('pdfkey'), start=$('recognizepdf');
  let selected=null, pending=null, result=null, previewURL=null;
  function busy(on) {
    $('pdfbusy').hidden=!on;
    $('pdfcancel').textContent=on?'Stop waiting':'Cancel';
    for(const el of [key,$('choosepdf'),$('pdfcheck')])el.disabled=on;
    start.disabled=on||!selected;
  }
  function message(text='',problem='') {
    status.textContent=text;
    error.textContent=problem;
  }
  function reset() {
    pending?.abort();
    pending=null;
    if(previewURL)URL.revokeObjectURL(previewURL);
    previewURL=null;
    key.value=input.value='';
    selected=result=null;
    $('pdfpreview').replaceChildren();
    $('pdftitleinput').value='';
    $('pdfresult').hidden=$('openpdfscore').hidden=true;
    $('pdfsetup').hidden=start.hidden=false;
    dialog.classList.remove('ready');
    busy(false);
    message();
  }
  function pick(file) {
    selected=null;
    message();
    if(file?.size>limit) message('','Choose a PDF of 12 MB or less.');
    else if(file && file.size<6)message('','This PDF is empty or incomplete.');
    else selected=file||null;
    $('pdfname').textContent=selected?.name||'Choose a PDF';
    $('pdfsize').textContent=selected?((selected.size/1e6).toFixed(2)+' MB · Choose another'):'Printed sheet music · up to 12 MB';
    busy(false);
  }
  function open(file) {
    if(ink.current || ink.strokes.length)return toast('Finish your Pencil strokes before importing.');
    if(dialog.open) {
      if(file && !pending && !result)pick(file);
      return;
    }
    if(document.querySelector('dialog[open]'))return;
    stop();
    reset();pick(file);
    dialog.showModal();
  }
  function cancel() {
    if(!pending) { dialog.close();reset();return; }
    pending.abort();
    pending=null;
    busy(false);
    message('Stopped waiting. The server may still finish a request it received.');
  }
  dialog.oncancel=e=>{e.preventDefault();cancel();};
  dialog.onclose=()=>{if(!dialog.open)reset();};
  $('pdfcancel').onclick=cancel;
  $('choosepdf').onclick=()=>{input.value='';input.click();};
  input.onchange=()=>{if(input.files[0])pick(input.files[0]);};
  $('pdfcheck').onclick=()=>request(true);
  start.onclick=()=>request(false);
  async function request(check) {
    if(pending || (!check&&!selected))return;
    if(!key.value.trim()) {message('','Enter your notaWrite import key.');key.focus();return;}
    if(!navigator.onLine)return message('','PDF recognition needs an internet connection.');
    const controller=pending=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),check?75000:255000);
    busy(true);
    message(check?'Checking the recognition server…':'Recognizing music. This can take several minutes.');
    try {
      const headers={'X-NotaWrite-Key':key.value.trim()};
      const file=selected;
      if(!check) {
        if(await file.slice(0,5).text()!=='%PDF-') throw new Error('Select a valid PDF file.');
        headers['Content-Type']='application/pdf';
      }
      const response=await fetch(api(check?'/api/omr/check':'/api/omr/recognize'),{
        method:'POST',headers,body:check?undefined:file,signal:controller.signal,cache:'no-store',redirect:'error'
      });
      if(!response.ok) {
        const info=await response.json().catch(()=>null);
        throw new Error(info?.error||'PDF service returned HTTP '+response.status+'. Check the Worker deployment.');
      }
      if(check) {
        const info=await response.json();
        if(!info.available)throw new Error('The recognition service is unavailable.');
        if(pending===controller)message('Connected. Ready to recognize printed music.');
        return;
      }
      const xml=await response.text();
      if(controller!==pending)return;
      const inspected=await inspect(xml,file.name);
      if(controller!==pending)return;
      const {score,svg,pitches,over}=inspected;
      result={score,xml};
      key.value='';
      const preview=document.createElement('img');
      preview.alt='Opening measures of the recognized score';
      previewURL=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
      preview.src=previewURL;
      $('pdfpreview').replaceChildren(preview);
      $('pdftitleinput').value=score.title;
      const n=score.parts.length,bars=score.parts[0].measures.length;
      $('pdfsummary').textContent=[pitches+' pitched notes',n+(n===1?' staff':' staves'),bars+(bars===1?' bar':' bars')].join(' · ');
      $('pdfsetup').hidden=start.hidden=true;
      $('pdfresult').hidden=$('openpdfscore').hidden=false;
      dialog.classList.add('ready');
      dialog.scrollTop=0;
      message(over?over+' overfilled staff measures need review.':'');
    } catch(err) {
      if(controller===pending)message('',controller.signal.aborted?'Recognition timed out. Try fewer pages.':
        err instanceof TypeError?'Connection failed. Check your network and try again.':err.message);
    } finally {
      clearTimeout(timeout);
      if(controller===pending){pending=null;busy(false);}
    }
  }
  $('pdfxml').onclick=async()=>{
    if(!result)return;
    const name=safeName($('pdftitleinput').value)+'.musicxml';
    const mime='application/vnd.recordare.musicxml+xml';
    const file=new File([result.xml],name,{type:mime});
    if(navigator.canShare?.({files:[file]})) {
      try {await navigator.share({files:[file]});return;}
      catch(e){if(e.name==='AbortError')return;}
    }
    download(name,result.xml,mime);
  };
  $('openpdfscore').onclick=()=>{
    if(!result)return;
    const {score}=result;
    score.title=$('pdftitleinput').value.trim()||score.title;
    if(switchScore(score)) {
      reset();
      toast('Opened '+score.title+' as a new score.');
    }
  };
  return {open};
}
