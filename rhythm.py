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
x,y,g=staff()
for i in range(3):
 u=x-(9-i*3)*g
 head(u,y-i*g,g)
 stem(u,y-i*g,g)
p.click('#convert')
assert len(notes()[0])==3,notes()
prior=notes()
x,y,g=staff()
head(x-1.8*g,y-g,g,1)
stem(x-1.8*g,y-g,g)
print(status())
p.click('#convert')
p.wait_for_selector('#inkreview[open]')
assert p.is_disabled('#applyink') and notes()==prior
assert '5 / 4' in p.inner_text('#rhythmRows'),p.inner_text('#rhythmRows')
if os.getenv('CAPTURE'):p.screenshot(path='../../notaWrite-0.9.6-Fix.png')
p.click('.rhythmFix')
assert 'Full bar' in p.inner_text('#rhythmRows')
p.click('[aria-label="Raise pitch one staff step"]')
p.click('#hearInk')
p.wait_for_function('notaWrite.playback.nodes.size>0')
assert notes()==prior
p.click('#applyink')
assert notes()[0][-1][:3]==['a',4,4],notes()
p.click('#undo')
assert notes()==prior
x,y,g=staff(1)
for i in range(2):
 u=x-(7-i*3.5)*g
 head(u,y-i*g,g)
 stem(u,y-i*g,g)
p.click('#editink')
p.locator('#readings select').nth(1).select_option('1')
assert p.is_disabled('#applyink')
p.locator('.rhythmFix').last.click()
assert 'Full bar' in p.inner_text('#rhythmRows')
if os.getenv('CAPTURE'):p.screenshot(path='../../notaWrite-0.9.6-Review.png')
p.click('#inkreview [data-close]')
assert notes()==prior and ev('notaWrite.ink.strokes.length')==4
p.click('#editink')
p.click('#applyink')
assert len(notes()[1])==2
p.click('#undo')
assert notes()==prior
assert not errors,errors
print('Overfull bar, fixes, step pitch, audio, cancel, grouped Undo passed')
b.close()
pw.stop()
s.shutdown()
