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
assert p.input_value('#timing')=='850'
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
assert not p.locator('.pal--durations').is_visible()
assert p.locator('g.mRest').count() and not p.locator('g.mRest').first.is_visible()
ev('notaWrite.editor.armed.dur=64')
p.keyboard.press('2')
assert ev('notaWrite.editor.armed.dur')==64
x,y,g=staff()
for i in range(3):
 u=x-(6-i*2.3)*g
 head(u,y-i*g,g)
 stem(u,y-i*g,g)
p.wait_for_timeout(1200)
print(notes(),status())
assert [n[2] for n in notes()[0]]==[4,4,4]
def tap():
 box=p.locator('g.note .notehead').nth(1).bounding_box()
 stroke([(box['x']+box['width']/2,box['y']+box['height']/2)])
 assert ev("notaWrite.editor.selection===notaWrite.editor.score.parts[0].measures[0].voices[0].elements[1].id")
tap()
p.click('[data-delete]')
assert [n[0] for n in notes()[0]]==['e','b']
assert p.is_disabled('[data-delete]')
p.keyboard.press('Delete')
assert len(notes()[0])==2
p.click('#undo')
tap()
p.keyboard.press('Backspace')
assert [n[0] for n in notes()[0]]==['e','b']
ev("()=>{const e=notaWrite.editor;e.addToChord(e.score.parts[0].measures[0].voices[0].elements[0].id,'g',4)}")
box=p.locator('g.chord g.note .notehead').first.bounding_box()
stroke([(box['x']+box['width']/2,box['y']+box['height']/2)])
assert ev('!!notaWrite.editor.selectedHead')
p.click('[data-delete]')
assert len(notes()[0])==2 and notes()[0][0][3]=='note'
p.click('#undo')
assert notes()[0][0][3]=='chord'
p.click('#tapmode')
p.wait_for_selector('.pal--durations')
assert not errors,errors
print('Automatic duration, clear staff, selection, delete and undo passed')
b.close()
pw.stop()
s.shutdown()
