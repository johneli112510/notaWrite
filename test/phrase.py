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
p.select_option('#timing','-1')
p.wait_for_timeout(500)
x,y,g=staff()
print(x,y,g,ev("document.querySelector('g.staff').getBoundingClientRect().width"))
def draw(*pts):
 stroke([(x+(a-36)*g,y+(b-4)*g) for a,b in pts])
xs=[0,3.5,7.5,10.5,17,20.5,24,27]
ys=[2.5,0,.5,1,1.5,2,1.5,1]
for a,b in zip(xs,ys):
 draw((a-.24,b+.32),(a+.24,b-.32))
for a,b in zip(xs,ys):
 draw((a-.45,b+.6),(a-.36,5.8-.1*a if a<15 else 5.8-.08*(a-17)))
p.wait_for_timeout(1000)
assert not notes()[0]
draw((.35,5.7),(10.3,4.6))
draw((16.6,5.8),(26.6,5))
for i in [1,4]:
 a,b=xs[i]-1.65,ys[i]
 for j in [0,.42]:draw((a+j,b-.9),(a+j,b+.9))
 for j in [-.3,.3]:draw((a-.3,b+j+.2),(a+.75,b+j-.2))
print(status())
if os.getenv('CAPTURE'):p.screenshot(path='/tmp/writing.png')
draw(*[(i*.7-1,-3.4*math.sin(i*math.pi/40)) for i in range(41)])
print(status())
p.wait_for_timeout(800)
assert [n[0] for n in notes()[0]]==list('afedcbcd')
if os.getenv('CAPTURE'):p.screenshot(path='/tmp/result.png')
print(status(),notes(),errors)
assert len(notes()[0])==8 and all(n[2]==8 for n in notes()[0])
assert ev("document.querySelectorAll('g.beam').length===2 && document.querySelectorAll('g.slur').length===1")
assert ev("notaWrite.editor.score.parts[0].measures[0].voices[0].elements.map(n=>n.accid||'-').join('')")== '-s--s---'
assert ev("""async()=>{const xml=(await import('/js/render/musicxml.js')).scoreToMusicXML(notaWrite.editor.score);return new DOMParser().parseFromString(xml,'text/xml').querySelectorAll('slur').length===2}""")
p.click('#undo')
assert not notes()[0]
p.click('#redo')
assert len(notes()[0])==8
assert not errors,errors
p.context.browser.close()
pw.stop()
s.shutdown()
