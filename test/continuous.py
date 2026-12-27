import http.server,threading,os
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[1] / 'public')
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),http.server.SimpleHTTPRequestHandler)
threading.Thread(target=s.serve_forever,daemon=True).start()
from playwright.sync_api import sync_playwright
pw=sync_playwright().start()
b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
p=b.new_page(viewport={'width':1024,'height':768})
errors=[]
p.on('pageerror',lambda e:errors.append(str(e)))
p.goto(f'http://localhost:{s.server_port}/')
p.wait_for_function('window.notaWrite')
ev=p.evaluate
print(ev("typeof notaWrite"))
p.click('#pencil')
p.wait_for_selector('.ink.is-on',timeout=2500)
p.select_option('#timing','0')
def staff(i=0):
 return ev("""async i=>{const el=document.querySelectorAll('g.staff')[i], g=(await import('/js/render/engraver.js')).staffGeometry(el),m=el.getScreenCTM();return [el.getBoundingClientRect().right,g.bottomY*m.d+m.f,g.gap*m.d]}""",i)
import math
def stroke(pts):
 p.evaluate("""pts=>{const c=document.querySelector('.ink');const fire=(type,[clientX,clientY])=>c.dispatchEvent(new PointerEvent(type,{pointerType:'pen',pointerId:7,clientX,clientY,pressure:.5,bubbles:true,cancelable:true}));fire('pointerdown',pts[0]);for(const pt of pts.slice(1))fire('pointermove',pt);fire('pointerup',pts.at(-1))}""",pts)
def head(x,y,g,n=2):
 stroke([(x+.6*g*math.cos(i*math.pi/12),y+.45*g*math.sin(i*math.pi/12)) for i in range(n*24+1)])
def stem(x,y,g):
 stroke([(x+.6*g,y-g*i/5) for i in range(17)])
def status():
 return p.inner_text('#inkstatus')
def notes():
 return ev("notaWrite.editor.score.parts[0].measures.map(m=>m.voices[0].elements.map(e=>[e.pname,e.oct,e.dur,e.kind]))")
p.set_default_timeout(5000)
p.set_viewport_size({'width':1180,'height':850})
p.wait_for_timeout(350)
p.select_option('#timing','-3')
def write(bar,n=2):
 x,y,g=staff(bar)
 for i in range(n):
  u=x-(3+(n-1-i)*2.8)*g
  head(u,y-i*g,g)
  stem(u,y-i*g,g)
 print(status())
write(1)
write(0)
assert not any(notes())
p.click('#editink')
p.wait_for_selector('#inkreview[open]')
assert p.locator('.rhythmCheck').count()==2
assert 'Bar 1' in p.locator('#readings legend').first.inner_text()
assert 'Bar 2' in p.locator('#readings legend').last.inner_text()
if os.getenv('CAPTURE'):p.screenshot(path='../../notaWrite-0.9.7-Continuous.png')
p.click('#applyink')
assert [len(v) for v in notes()]==[2,2,0,0],notes()
p.click('#undo')
assert not any(notes())
p.click('#redo')
old=notes()
assert [len(v) for v in old]==[2,2,0,0]
write(0,1)
write(1,1)
p.click('#editink')
p.locator('#readings fieldset').last.locator('select').nth(1).select_option('1')
assert p.is_disabled('#applyink')
assert notes()==old
p.locator('.rhythmFix').filter(has_text='Note ').click()
p.click('#applyink')
assert [len(v) for v in notes()]==[3,3,0,0],notes()
p.click('#undo')
assert notes()==old
p.select_option('#timing','-4')
write(2,1)
write(3,1)
p.wait_for_timeout(3400)
assert [len(v) for v in notes()]==[2,2,1,1],notes()
p.click('#undo')
assert notes()==old
p.select_option('#timing','-3')
write(2,1)
write(3,1)
p.click('#editink')
p.once('dialog',lambda d:d.accept())
p.get_by_role('button',name='Redraw bar 3').click()
assert notes()==old and ev('notaWrite.ink.strokes.length')==2
p.click('#convert')
assert [len(v) for v in notes()]==[2,2,0,1]
p.click('#undo')
assert notes()==old
assert not errors,errors
print('Continuous review, ordering, overflow, auto, preservation and undo/redo passed')
b.close()
pw.stop()
s.shutdown()
