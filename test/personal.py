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
p.set_default_timeout(5000)
def write():
 x,y,g=staff()
 head(x-6*g,y-g,g,1)
 stem(x-6*g,y-g,g)
 p.wait_for_timeout(1100)
 print(status(),notes())
 return notes()[0][0][2]
assert write()==2
p.click('#undo')
p.click('#calibrate')
def example(scale=1):
 box=p.locator('#practiceInk').bounding_box()
 def line(pts):
  ev("""pts=>{const c=document.querySelector('#practiceInk');const fire=(type,[clientX,clientY])=>c.dispatchEvent(new PointerEvent(type,{pointerType:'pen',pointerId:7,clientX,clientY,bubbles:true,cancelable:true}));fire('pointerdown',pts[0]);for(const pt of pts.slice(1))fire('pointermove',pt);fire('pointerup',pts.at(-1))}""",[[box['x']+box['width']*(280+30*x*scale)/560,box['y']+box['height']*(155+30*y*scale)/310] for x,y in pts])
 line([(.6*math.cos(i*math.pi/12),.45*math.sin(i*math.pi/12)) for i in range(25)])
 line([(.6,-i/5) for i in range(17)])
example()
p.click('#learnInk')
print(p.inner_text('#sampleMessage'))
example(.93)
assert 'Personal match' in p.inner_text('#sampleMessage')
p.screenshot(path='/tmp/MyPencil.png')
p.select_option('#sampleDur','2')
example()
p.click('#learnInk')
assert 'Too similar' in p.inner_text('#sampleMessage')
p.click('#profileDone')
assert not notes()[0]
p.reload()
p.wait_for_function('!!window.notaWrite')
p.click('#pencil')
p.wait_for_selector('.ink.is-on')
assert write()==4
assert 'My Pencil' in status()
assert notes()[0][0][:2]==['g',4]
p.click('#undo')
p.click('#calibrate')
p.once('dialog',lambda d:d.accept())
p.click('#resetProfile')
p.click('#profileDone')
assert write()==2
assert not errors,errors
print('Personal overrides, variation, persistence, conflict rejection, reset and pitch passed')
b.close()
pw.stop()
s.shutdown()
