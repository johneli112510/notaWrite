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
    x,y,g=at()
    p.mouse.move(x,y)
    assert p.text_content('.entryGhost text')=='G4'
    p.mouse.down()
    assert not notes()
    p.mouse.move(x,y-g)
    p.mouse.up()
    assert notes()==[['b',4]],(notes(),errors)
    p.click('[data-dur="8"]')
    enter(0,0)
    assert notes()==[['b',4],['e',8]],notes()
    p.mouse.click(*hit(0))
    p.select_option('#entrymode','replace')
    enter(0,3)
    assert notes()==[['a',4],['e',8]],notes()
    assert p.input_value('#entrymode')=='insert'
    p.click('#undo')
    assert notes()==[['b',4],['e',8]]
    p.click('#redo')
    x,y=hit(0)
    p.mouse.move(x,y);p.mouse.down();p.mouse.move(x,y-g,steps=3);p.mouse.up()
    assert notes()[0]==['c',4],notes()
    p.mouse.click(*hit(1))
    p.click('#nextnote')
    enter(0,4)
    p.click('[data-dur="2"]')
    enter(0,3)
    assert p.get_attribute('.entryCursor','data-bar')=='2',notes()
    enter(1,0)
    assert notes(1)==[['e',2]],notes(1)
    p.click('#pianobutton');p.click('#write')
    p.select_option('#entrymode','replace')
    p.get_by_role('button',name='Piano C4',exact=True).click()
    assert notes(1)==[['c',2]]
    p.click('#closekeys')
    p.wait_for_timeout(350)
    x,y,g=at(1,5)
    x-=20
    p.mouse.move(x,y)
    if os.getenv('CAPTURE'):p.screenshot(path='../../notaWrite-0.9.5-Entry.png')
    p.mouse.click(*hit(0))
    p.keyboard.press('3')
    p.keyboard.press('d')
    assert notes()==[['c',4],['d',4],['e',8],['b',8]],notes()
    assert notes(1)==[['a',2],['c',2]],notes(1)
    p.click('#undo')
    assert notes(1)==[['c',2]]
    p.click('#redo')
    assert notes(1)==[['a',2],['c',2]]
    p.click('#pencil')
    p.wait_for_selector('.ink.is-on')
    assert not p.is_visible('#entrymode') and not p.is_visible('.entryCursor')
    assert not errors,errors
    print('Entry preview, duration, Replace, Undo, drag, next bar, piano and Pencil passed')
    browser.close()
server.shutdown()
