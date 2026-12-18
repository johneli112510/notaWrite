import {setupReview} from './review.js';
import { InkCanvas } from './inkcanvas.js';

export function setupPencil(editor, toast) {
  const get = id => document.getElementById(id);
  const toggle = get('pencil'), bar = get('inkbar'), status = get('inkstatus');
  const ink = new InkCanvas({container:editor.container, editor,
    onResult: result => { status.textContent = result.message; status.scrollLeft = 0; }});
  const timing = get('timing');
  ink.changed = () => {
    const empty = !ink.strokes.length;
    for (const id of ['clearink','backstroke','convert','editink']) get(id).disabled = empty;
    if (empty) status.textContent = ink.sketch ? 'Write / heads, stems and beams. Slur to finish or tap Convert.' : 'Draw a notehead and stem on the staff.';
  };
  timing.value='850';
  timing.onchange = () => {
    const sketch=timing.value==='-1';
    if(sketch!==!!ink.sketch && (ink.current || ink.strokes.length)){
      timing.value=ink.sketch?'-1':String(ink.pause);
      return toast('Finish your ink before changing the layout');
    }
    ink.sketch=sketch;
    ink.pause=sketch?0:Number(timing.value);
    if(ink.enabled && editor.wideBars!==sketch){editor.wideBars=sketch;editor.render();ink.resize();}
    ink.schedule();
  };
  timing.onchange();
  get('penhelp').onclick = () => get('writing').showModal();
  get('clearink').onclick = () => ink.discard();
  get('backstroke').onclick = () => { ink.strokes.pop(); ink.redraw(); ink.schedule(); };
  get('convert').onclick = () => ink.finish(true);
  setupReview(ink);
  toggle.disabled = false;
  toggle.onclick = async () => {
    if (ink.strokes.length || ink.current) return toast('Convert or clear your ink first');
    toggle.disabled = true;
    try {
      if (!ink.enabled) await ink.load();
      const on = !ink.enabled;
      bar.hidden = !on;
      toggle.setAttribute('aria-pressed', String(on));
      document.body.classList.toggle('is-writing', on);
      for(const pad of document.querySelectorAll('.pal--durations [data-dur]')) pad.disabled=on;
      ink.setEnabled(on);
      if(ink.sketch){editor.wideBars=on;editor.render();ink.resize();}
      editor.onStateChange(editor);
      ink.changed();
    } catch { toast('Pencil model unavailable. Reconnect and try again.'); }
    finally { toggle.disabled = false; }
  };
  editor.history.onChange(() => {
    if (ink.current || ink.strokes.length) {
      ink.discard();
      status.textContent = 'Score changed · redraw on the updated staff';
    }
  });
  new ResizeObserver(() => ink.resize()).observe(editor.container);
  return ink;
}
