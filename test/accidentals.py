"""Browser checks for score switching and audio. Run with Python Playwright."""
from pathlib import Path
import http.server, threading, os
from playwright.sync_api import sync_playwright
os.chdir(Path(__file__).resolve().parents[1] / 'public')
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),http.server.SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    p=browser.new_page(viewport={'width':1024,'height':768})
    errors=[]
    p.set_default_timeout(4000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    p.goto(f'http://localhost:{server.server_port}/')
    p.wait_for_function("!!window.notaWrite")
    ev=p.evaluate
    ev('window.ed=notaWrite.editor;true')
    def at(bar=0,step=2):
        return ev("""async ([i,s])=>{const staff=document.querySelectorAll('g.staff')[i],m=staff.getScreenCTM(),g=(await import('/js/render/engraver.js')).staffGeometry(staff);return [staff.getBoundingClientRect().right-13,(g.bottomY-g.halfStep*s)*m.d+m.f,g.gap*m.d]}""",[bar,step])
    def notes(i=0):
        return ev("i=>ed.score.parts[0].measures[i].voices[0].elements.map(n=>[n.pname,n.dur])",i)
    def enter(bar,step):
        x,y,g=at(bar,step)
        p.mouse.click(x,y)
    def hit(i):
        r=p.locator('g.note .notehead').nth(i).bounding_box()
        return r['x']+r['width']/2,r['y']+r['height']/2
    def button(value):
        return p.locator('[data-accid="'+value+'"]')
    def tap(value):
        button(value).click()
    def active(value):
        assert button(value).get_attribute('aria-pressed')=='true',value
    def signs():
        return ev('ed.score.parts[0].measures[0].voices[0].elements.map(e=>e.accid)')
    for sign in ['s','f','n','ss','ff']:
        tap(sign);active(sign);tap(sign);active('none')
    tap('s');enter(0,1)
    assert signs()==['s']
    tap('s');active('none')
    enter(0,3)
    assert signs()==['s',None]
    p.mouse.click(*hit(0))
    active('s')
    tap('none');active('none')
    assert signs()==[None,None]
    assert not p.locator('g.note g.accid use').count()
    p.click('#undo');active('s')
    p.click('#redo');active('none')
    for sign in ['s','f','n','ss','ff']:
        tap(sign);active(sign)
        assert signs()[0]==sign
        tap(sign);active('none')
        assert signs()==[None,None]
    tap('n')
    assert ev('ed.lastMei.includes(\'accid="n"\')')
    tap('none')
    assert not ev('ed.lastMei.includes(\'accid="\')')
    ev("ed.addToChord(ed.selection,'a',4);true")
    p.mouse.click(*hit(0))
    tap('f')
    assert ev("ed.score.parts[0].measures[0].voices[0].elements[0].notes.filter(n=>n.accid==='f').length")==1
    tap('none')
    assert ev("ed.score.parts[0].measures[0].voices[0].elements[0].notes.every(n=>!n.accid)")
    assert not errors,errors
    print('All five signs, clear, next note, explicit natural, Undo, Redo and chord passed')
    browser.close()
server.shutdown()
