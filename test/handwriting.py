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
def beam(bar,count,down=False):
 x,y,g=staff(bar)
 tips=[]
 for i in range(2):
  u=x-(6-3*i)*g
  v=y-(3 if down else .5)*g-i*.5*g
  head(u,v,g)
  stem(u,v,-g if down else g)
  tips.append((u+(-.6 if down else .6)*g,v+(3.2 if down else -3.2)*g))
 for j in range(count):
  stroke([(xx,yy+j*.48*g*(-1 if down else 1)) for xx,yy in tips])
 print(status())
 assert status().count('beamed')==2
beam(0,1)
p.click('#convert')
assert [n[2] for n in notes()[0]]==[8,8]
assert ev("document.querySelectorAll('g.beam').length===1")
p.click('#undo')
assert not notes()[0]
p.click('#redo')
beam(1,2,True)
p.click('#convert')
assert [n[2] for n in notes()[1]]==[16,16]
assert ev("""async()=>{let m=await import('/js/render/musicxml.js'),xml=m.scoreToMusicXML(notaWrite.editor.score);
let bars=m.musicXmlToScore(xml).parts[0].measures;
return xml.includes('<beam number="2">begin</beam>') && bars.slice(0,2).every(bar=>{const els=bar.voices[0].elements;return els[0].beam && els[1].beam===els[0].beam})}""")
print('Engraving, group undo/redo and MusicXML beam round trip passed')
def draw(seq):
 stroke([(x+a*g,y+b*g) for a,b in seq])
def mark(kind):
 if kind=='f':
  draw([(-.25,-1.7),(-.25,.4)])
  draw([(-.25,-.35),(.18,-.55),(.48,-.32),(.3,.09),(-.25,.4)])
 else:
  d=.32 if kind=='n' else -.08
  for a,offset in [(-.27,-d),(.27,d)]:draw([(a,-1+offset),(a,1+offset)])
  for b0 in [-.32,.38]:draw([(-.55,b0+.1),(.55,b0-.1)])
for kind,symbol in [('s','♯'),('f','♭'),('n','♮')]:
 x,y,g=staff(2)
 x-=6*g
 y-=g
 mark(kind)
 head(x+1.6*g,y,g)
 stem(x+1.6*g,y,g)
 print(status())
 assert symbol in status()
 if kind=='n':p.click('#convert')
 else:p.click('#clearink')
assert ev("notaWrite.editor.score.parts[0].measures[2].voices[0].elements[0].accid==='n'")
x,y,g=staff(3)
x-=6*g
for offset,label in [(-2.75,'whole'),(-2.25,'half')]:
 draw([(-.55,offset-.12),(.55,offset-.12),(-.55,offset),(.55,offset+.12)])
 print(status())
 assert label in status() and 'Rest' in status()
 p.click('#clearink')
draw([(-.3,-3.3),(.45,-2.6),(-.35,-1.9),(.4,-1.3),(-.3,-.7)])
print(status())
assert 'Rest · quarter' in status()
p.click('#clearink')
draw([(.34,-3.1),(-.3,-1.25)])
draw([(.34,-3.1),(0,-3.18),(-.15,-2.95),(.1,-2.82),(.34,-3.1)])
print(status())
assert 'Rest · eighth' in status()
p.click('#convert')
beam(3,1)
p.click('#editink')
assert p.locator('#readings fieldset').count()==2
p.locator('#readings .pitchline select').nth(2).select_option('32')
p.locator('#readings .pitchline select').nth(3).select_option('s')
if os.getenv('CAPTURE'):p.screenshot(path='/tmp/reading.png')
p.click('#applyink')
assert ev("notaWrite.editor.score.parts[0].measures[3].voices[0].elements.some(e=>e.pname==='g' && e.accid==='s')")
print('Accidentals, rests and review passed')
p.click('#tapmode')
ev('window.ed=notaWrite.editor;ed.select(ed.score.parts[0].measures[0].voices[0].elements[0].id)')
p.click('#beamtool')
p.click('#unbeam')
assert ev("document.querySelectorAll('g.beam').length===2")
p.click('#beamtool')
p.click('#beamoptions button')
assert ev("document.querySelectorAll('g.beam').length===3")
p.click('#undo')
assert ev("document.querySelectorAll('g.beam').length===2")
p.click('#redo')
assert ev("document.querySelectorAll('g.beam').length===3")
print('Manual beam, ungroup and undo passed')
p.click('#pencil')
p.wait_for_selector('.ink.is-on')
p.click('#sizeUp')
x,y,g=staff(2)
x-=5*g
head(x,y,g)
stem(x,y,g)
p.click('#editink')
p.locator('#readings select').first.select_option('rest')
p.locator('#readings select').nth(1).select_option('8')
p.check('#readings .inkchecks input >> nth=0')
p.click('#applyink')
assert ev('ed.score.parts[0].measures[2].voices[0].elements.some(e=>e.kind==="rest"&&e.dur===8&&e.dots===1)')
print('Zoom and rest correction passed')
assert not errors, errors
b.close()
pw.stop()
