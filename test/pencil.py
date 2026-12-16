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
x,y,g=staff()
print(x,y,g)
for i in range(3):
 u=x-(6-i*2.3)*g
 head(u,y-i*g,g)
 stem(u,y-i*g,g)
 print(status())
p.click('#convert')
print(notes(),status())
assert [v[0] for v in notes()[0]]==['e','g','b']
p.click('#undo')
assert len(notes()[0])==2
p.click('#redo')
assert len(notes()[0])==3
x,y,g=staff(1)
x-=4*g
head(x,y,g,1)
print(status())
assert 'whole' in status()
stem(x,y,g)
assert 'half' in status()
p.click('#backstroke')
assert 'whole' in status()
p.click('#clearink')
head(x,y,g)
head(x,y-g,g)
stem(x,y,g)
print(status())
assert 'E4+G4' in status()
p.click('#convert')
assert notes()[1][0][3]=='chord'
p.select_option('#timing','850')
x,y,g=staff(2)
x-=5*g
stroke([(x+.6*g*math.cos(i*math.pi/12),y+.45*g*math.sin(i*math.pi/12)) for i in range(49)]+[(x+.6*g,y-g*i/5) for i in range(1,17)])
p.wait_for_timeout(1100)
print(notes(),status())
assert notes()[2][0][:3]==['e',4,4]
p.click('#pencil')
p.wait_for_timeout(500)
print(ev("caches.keys()"))
s.shutdown(); s.server_close()
p.context.set_offline(True)
p.reload()
p.wait_for_function('window.notaWrite',timeout=4000)
p.click('#pencil',timeout=2500)
p.wait_for_selector('.ink.is-on',timeout=2500)
print("Offline",notes())
assert len(notes()[0])==3
assert ev("""async()=>{const {scoreToMusicXML,musicXmlToScore}=await import('/js/render/musicxml.js');const xml=scoreToMusicXML(notaWrite.editor.score);const bars=musicXmlToScore(xml).parts[0].measures;return bars[0].voices[0].elements.map(e=>e.pname).join('')==='egb' && bars[1].voices[0].elements[0].notes.length===2}""")
print('MusicXML round trip passed')
p.select_option('#timing','0')
x,y,g=staff(3)
x-=5*g
head(x,y,g)
stem(x,y,g)
stroke([(x+g*(.6+.9*math.sin(t/10*1.8)),y+g*(-3.2+1.55*t/10)) for t in range(11)])
print(status())
assert 'eighth' in status()
p.click('#clearink')
ev("notaWrite.editor.score.parts[0].clef='bass';notaWrite.editor.render()")
x,y,g=staff(3)
head(x-4*g,y,g)
stem(x-4*g,y,g)
print(status())
assert 'G2' in status()
p.click('#clearink')
p.set_viewport_size({'width':390,'height':844})
p.wait_for_timeout(300)
assert ev("document.querySelector('#pencil').getBoundingClientRect().right <= innerWidth")
assert not errors, errors
b.close()
pw.stop()
print('Pencil smoke tests passed')
